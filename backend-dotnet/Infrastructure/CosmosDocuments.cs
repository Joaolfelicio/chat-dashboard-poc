using System.Globalization;
using System.Net;
using System.Text.Json;

namespace DashboardPort.Infrastructure;

internal sealed class CosmosDocuments(
    HttpClient http,
    Uri endpoint,
    ContainerAppIdentity identity,
    string database
) : IDisposable
{
    internal static CosmosDocuments FromConfig(IConfiguration config, ContainerAppIdentity identity)
    {
        if (
            !Uri.TryCreate(config["COSMOS_ENDPOINT"], UriKind.Absolute, out var endpoint)
            || endpoint.Scheme != Uri.UriSchemeHttps
            || !endpoint.IsDefaultPort
            || !endpoint.IdnHost.EndsWith(
                ".documents.azure.com",
                StringComparison.OrdinalIgnoreCase
            )
            || endpoint.UserInfo.Length != 0
            || endpoint.Query.Length != 0
            || endpoint.Fragment.Length != 0
            || endpoint.AbsolutePath != "/"
            || string.IsNullOrWhiteSpace(config["COSMOS_DATABASE"])
        )
        {
            throw new InvalidOperationException(
                "Configure the Azure Cosmos account URL and database."
            );
        }
        return new CosmosDocuments(
            new HttpClient(new HttpClientHandler { AllowAutoRedirect = false })
            {
                Timeout = TimeSpan.FromSeconds(8),
                MaxResponseContentBufferSize = 256 * 1024,
            },
            endpoint,
            identity,
            config["COSMOS_DATABASE"]!
        );
    }

    internal async Task<HttpResponseMessage> SendAsync(
        string collection,
        string partition,
        HttpMethod method,
        CancellationToken cancellation,
        byte[]? body = null,
        string? id = null,
        string? continuation = null,
        bool query = false
    )
    {
        var token = await identity.GetTokenAsync("https://cosmos.azure.com/", cancellation)
            ?? throw new HttpRequestException("Cosmos credentials are unavailable.");
        var resource = $"dbs/{Uri.EscapeDataString(database)}/colls/{collection}/docs";
        if (id is not null)
        {
            resource += "/" + Uri.EscapeDataString(id);
        }
        var target = new Uri(endpoint, resource);

        for (var retries = 0; ; retries++)
        {
            using var request = new HttpRequestMessage(method, target);
            request.Headers.TryAddWithoutValidation(
                "Authorization",
                Uri.EscapeDataString($"type=aad&ver=1.0&sig={token}")
            );
            request.Headers.Add(
                "x-ms-date",
                DateTimeOffset.UtcNow.ToString("R", CultureInfo.InvariantCulture)
            );
            request.Headers.Add("x-ms-version", "2018-12-31");
            request.Headers.Add(
                "x-ms-documentdb-partitionkey",
                JsonSerializer.Serialize(new[] { partition })
            );
            if (body is not null)
            {
                request.Content = new ByteArrayContent(body);
                request.Content.Headers.ContentType = new(
                    query ? "application/query+json" : "application/json"
                );
            }

            if (query)
            {
                request.Headers.Add("x-ms-documentdb-isquery", "True");
                request.Headers.Add("x-ms-max-item-count", "100");
                if (continuation is not null)
                {
                    request.Headers.TryAddWithoutValidation("x-ms-continuation", continuation);
                }
            }

            var reply = await http.SendAsync(request, cancellation);
            if (reply.StatusCode != HttpStatusCode.TooManyRequests || retries == 5)
            {
                return reply;
            }
            var delay =
                reply.Headers.TryGetValues("x-ms-retry-after-ms", out var values)
                && long.TryParse(
                    values.FirstOrDefault(),
                    NumberStyles.None,
                    CultureInfo.InvariantCulture,
                    out var ms
                )
                    ? Math.Clamp(ms, 25, 2000)
                    : 100 * (1 << retries);
            reply.Dispose();
            await Task.Delay(TimeSpan.FromMilliseconds(delay), cancellation);
        }
    }

    public void Dispose() => http.Dispose();
}
