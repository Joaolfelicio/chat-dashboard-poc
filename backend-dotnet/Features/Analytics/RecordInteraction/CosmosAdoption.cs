using System.Globalization;
using System.Net;
using System.Text.Json;
using DashboardPort.Infrastructure;

namespace DashboardPort.Features.Analytics.RecordInteraction;

internal sealed class CosmosAdoption(
    HttpClient http, Uri endpoint, ContainerAppIdentity identity, string database, string pilotId)
    : IAdoptionStore, IDisposable
{
    private readonly Uri documents = new(endpoint, $"dbs/{Uri.EscapeDataString(database)}/colls/adoption/docs");

    internal static CosmosAdoption FromConfig(IConfiguration config, ContainerAppIdentity identity)
    {
        if (!Uri.TryCreate(config["COSMOS_ENDPOINT"], UriKind.Absolute, out var endpoint) ||
            endpoint.Scheme != Uri.UriSchemeHttps || !endpoint.IsDefaultPort ||
            !endpoint.IdnHost.EndsWith(".documents.azure.com", StringComparison.OrdinalIgnoreCase) ||
            endpoint.UserInfo.Length != 0 || endpoint.Query.Length != 0 || endpoint.Fragment.Length != 0 ||
            endpoint.AbsolutePath != "/" || string.IsNullOrWhiteSpace(config["COSMOS_DATABASE"]) ||
            string.IsNullOrWhiteSpace(config["PILOT_ID"]))
            throw new InvalidOperationException("Configure the Azure Cosmos account URL, database, and pilot partition.");

        return new CosmosAdoption(new HttpClient(new HttpClientHandler { AllowAutoRedirect = false })
        {
            Timeout = TimeSpan.FromSeconds(8),
            MaxResponseContentBufferSize = 64 * 1024,
        }, endpoint, identity, config["COSMOS_DATABASE"]!, config["PILOT_ID"]!);
    }

    public async Task<RecordOutcome> RecordAsync(AdoptionEvent interaction, CancellationToken cancellation)
    {
        try
        {
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
            deadline.CancelAfter(TimeSpan.FromSeconds(12));

            var token = await identity.GetTokenAsync("https://cosmos.azure.com/", deadline.Token);
            if (token is null)
                return RecordOutcome.Unavailable;

            var id = interaction.InteractionId.ToString("D");
            var document = JsonSerializer.SerializeToNode(interaction, JsonSerializerOptions.Web)!.AsObject();
            document["id"] = id;
            document["pilotId"] = pilotId;

            using var create = await SendAsync(HttpMethod.Post, documents, JsonSerializer.SerializeToUtf8Bytes(document),
                token, deadline.Token);
            if (create.StatusCode == HttpStatusCode.Created)
                return RecordOutcome.Recorded;
            if (create.StatusCode != HttpStatusCode.Conflict)
                return RecordOutcome.Unavailable;

            var point = new Uri(documents.AbsoluteUri + "/" + id);
            // A competing writer may have won. Read the winner before accepting the replay.
            using var existing = await SendAsync(HttpMethod.Get, point, null, token, deadline.Token);
            if (existing.StatusCode != HttpStatusCode.OK)
                return RecordOutcome.Unavailable;

            using var body = JsonDocument.Parse(await existing.Content.ReadAsByteArrayAsync(deadline.Token));
            var root = body.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("id", out var storedId) || storedId.ValueKind != JsonValueKind.String ||
                storedId.GetString() != id || !root.TryGetProperty("pilotId", out var partition) ||
                partition.ValueKind != JsonValueKind.String || partition.GetString() != pilotId ||
                root.Deserialize<AdoptionEvent>(JsonSerializerOptions.Web)?.Normalize() is not { } prior ||
                prior.InteractionId != interaction.InteractionId)
                return RecordOutcome.Unavailable;

            return prior.SameMetadata(interaction) ? RecordOutcome.Recorded : RecordOutcome.Conflict;
        }
        catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
        {
            return RecordOutcome.Unavailable;
        }
        catch (Exception error) when (error is HttpRequestException or JsonException)
        {
            return RecordOutcome.Unavailable;
        }
    }

    private async Task<HttpResponseMessage> SendAsync(HttpMethod method, Uri target, byte[]? body,
        string token, CancellationToken cancellation)
    {
        for (var retries = 0; ; retries++)
        {
            using var request = new HttpRequestMessage(method, target);
            request.Headers.TryAddWithoutValidation("Authorization", Uri.EscapeDataString($"type=aad&ver=1.0&sig={token}"));
            request.Headers.Add("x-ms-date", DateTimeOffset.UtcNow.ToString("R", CultureInfo.InvariantCulture));
            request.Headers.Add("x-ms-version", "2018-12-31");
            request.Headers.Add("x-ms-documentdb-partitionkey", JsonSerializer.Serialize(new[] { pilotId }));
            if (body is not null)
            {
                request.Content = new ByteArrayContent(body);
                request.Content.Headers.ContentType = new("application/json");
            }

            var reply = await http.SendAsync(request, cancellation);
            if (reply.StatusCode != HttpStatusCode.TooManyRequests || retries == 5)
                return reply;

            var delay = reply.Headers.TryGetValues("x-ms-retry-after-ms", out var values) &&
                        long.TryParse(values.FirstOrDefault(), NumberStyles.None, CultureInfo.InvariantCulture, out var ms)
                ? Math.Clamp(ms, 25, 2000)
                : 100 * (1 << retries);
            reply.Dispose();
            await Task.Delay(TimeSpan.FromMilliseconds(delay), cancellation);
        }
    }

    public void Dispose() => http.Dispose();
}
