using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using DashboardPort.Data;
using DashboardPort.Infrastructure;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal sealed record StructuredResult(
    Interpretation? Interpretation,
    FoundryError? Error = null,
    FoundryUsage? Usage = null
);

internal sealed class StructuredClient : IDisposable
{
    private readonly HttpClient http;
    private readonly Uri target;
    private readonly string deployment;
    private readonly string? token;
    private readonly ContainerAppIdentity? identity;
    private int remainingRequests;

    internal StructuredClient(
        HttpClient http,
        Uri endpoint,
        string deployment,
        string token,
        int cap
    )
        : this(http, endpoint, deployment, token, cap, null) { }

    private StructuredClient(
        HttpClient http,
        Uri endpoint,
        string deployment,
        string? token,
        int cap,
        ContainerAppIdentity? identity
    )
    {
        if (
            !FoundryProtocol.IsFoundryEndpoint(endpoint)
            || string.IsNullOrWhiteSpace(deployment)
            || (identity is null && string.IsNullOrWhiteSpace(token))
            || cap is <= 0 or > 200
        )
        {
            throw new ArgumentException(
                "Configure the Foundry URL, deployment, identity or scoped token, and request cap."
            );
        }
        this.http = http;
        target = new Uri(endpoint, "/openai/v1/responses");
        this.deployment = deployment;
        this.token = token;
        this.identity = identity;
        remainingRequests = cap;
    }

    internal static StructuredClient FromConfig(
        IConfiguration config,
        ContainerAppIdentity? identity = null
    )
    {
        if (
            identity is null
                && (
                    config["FOUNDRY_PREFLIGHT"] != "verified"
                    || !decimal.TryParse(
                        config["FOUNDRY_EVAL_MONTH_USD"],
                        NumberStyles.Number,
                        CultureInfo.InvariantCulture,
                        out var estimate
                    )
                    || estimate is <= 0 or > 10
                )
            || !int.TryParse(
                config["FOUNDRY_MAX_REQUESTS"],
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var cap
            )
            || cap is <= 0 or > 200
        )
        {
            throw new InvalidOperationException(
                "Verify the Foundry evaluation budget and configure a request cap."
            );
        }
        if (!Uri.TryCreate(config["FOUNDRY_ENDPOINT"], UriKind.Absolute, out var endpoint))
        {
            throw new InvalidOperationException("Configure the Azure Foundry resource URL.");
        }
        var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false })
        {
            Timeout = TimeSpan.FromSeconds(8),
            MaxResponseContentBufferSize = 1024 * 1024,
        };
        try
        {
            return new StructuredClient(
                http,
                endpoint,
                config["FOUNDRY_DEPLOYMENT"] ?? "",
                identity is null ? config["FOUNDRY_ENTRA_TOKEN"] : null,
                cap,
                identity
            );
        }
        catch
        {
            http.Dispose();
            throw;
        }
    }

    internal async Task<StructuredResult> InterpretAsync(
        InterpretRequest input,
        BikeShareFixture fixture,
        CancellationToken cancellation,
        Func<string, Task>? onText = null
    )
    {
        if (input.Dashboard is not { } dashboard)
        {
            return new(
                Interpretation.Unsupported("Attach a dashboard from Dashboards to explore trips.")
            );
        }
        var quoted = QuotedValues.Extract(input.Message);
        if (quoted.Values.Count > 20)
        {
            return new(Interpretation.Clarify("Send fewer quoted search values at a time."));
        }
        if (Interlocked.Decrement(ref remainingRequests) < 0)
        {
            return Failure(
                503,
                "eval_call_limit",
                "The configured evaluation request limit was reached."
            );
        }
        var catalog = new FilterCatalog(fixture);
        var body = new IntentContract(catalog, fixture).Request(
            deployment,
            input,
            quoted,
            onText is not null
        );
        using var request = new HttpRequestMessage(HttpMethod.Post, target)
        {
            Content = new StringContent(
                JsonSerializer.Serialize(body, JsonSerializerOptions.Web),
                Encoding.UTF8,
                "application/json"
            ),
        };
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        timeout.CancelAfter(http.Timeout);
        var deadline = timeout.Token;
        try
        {
            var accessToken = token
                ?? await identity!.GetTokenAsync("https://ai.azure.com/", deadline);
            if (accessToken is null)
            {
                return Failure(
                    503,
                    "provider_unauthenticated",
                    "Foundry credentials are temporarily unavailable."
                );
            }
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
            using var reply = await http.SendAsync(
                request,
                onText is null
                    ? HttpCompletionOption.ResponseContentRead
                    : HttpCompletionOption.ResponseHeadersRead,
                deadline
            );
            if (!reply.IsSuccessStatusCode)
            {
                return Failure(
                    503,
                    FoundryProtocol.ProviderErrorCode((int)reply.StatusCode),
                    "Foundry could not complete the inference request."
                );
            }
            await using var content = await reply.Content.ReadAsStreamAsync(deadline);
            using var response = onText is null
                ? await JsonDocument.ParseAsync(content, cancellationToken: deadline)
                : await FoundryResponseStream.ReadAsync(content, onText, deadline);
            using var plan = ReadPlan(response.RootElement);
            IntentExecutor.RequireShape(plan.RootElement, "plan");
            var outcome = new IntentExecutor(catalog, fixture, quoted.Values).Apply(
                plan.RootElement.GetProperty("plan"),
                dashboard
            );
            return new(outcome, Usage: FoundryProtocol.ReadUsage(response.RootElement));
        }
        catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
        {
            return Failure(503, "provider_timeout", "Foundry inference timed out.");
        }
        catch (HttpRequestException)
        {
            return Failure(503, "provider_unreachable", "Foundry inference could not be reached.");
        }
        catch (JsonException)
        {
            return Failure(
                502,
                "invalid_provider_output",
                "Foundry returned an invalid dashboard interpretation."
            );
        }
    }

    private static JsonDocument ReadPlan(JsonElement root)
    {
        if (
            IntentExecutor.Text(root, "status") != "completed"
            || !root.TryGetProperty("output", out var output)
            || output.ValueKind != JsonValueKind.Array
        )
        {
            throw new JsonException("Incomplete model response.");
        }
        JsonElement? text = null;
        foreach (var item in output.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                throw new JsonException("Invalid model response item.");
            }
            if (!item.TryGetProperty("content", out var content))
            {
                continue;
            }
            if (content.ValueKind != JsonValueKind.Array)
            {
                throw new JsonException("Invalid model response content.");
            }
            foreach (var part in content.EnumerateArray())
            {
                if (text.HasValue || IntentExecutor.Text(part, "type") != "output_text")
                {
                    throw new JsonException("Expected one structured result.");
                }
                text = part;
            }
        }
        return text.HasValue
            ? JsonDocument.Parse(IntentExecutor.Text(text.Value, "text"))
            : throw new JsonException("Missing structured result.");
    }

    private static StructuredResult Failure(int status, string code, string message) =>
        new(null, new FoundryError(status, code, message));

    public void Dispose() => http.Dispose();
}
