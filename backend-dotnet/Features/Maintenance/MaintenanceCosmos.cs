using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Serialization;
using DashboardPort.Infrastructure;

namespace DashboardPort.Features.Maintenance;

internal sealed class MaintenanceStorageException(Exception? cause = null)
    : Exception("Fleet data is temporarily unavailable.", cause);

internal sealed class MaintenanceCosmos(CosmosDocuments cosmos)
{
    private const string Collection = "maintenance";
    private const string Dataset = "fleet-maintenance-v1";
    private const int MaxPages = 40;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        RespectNullableAnnotations = true,
        Converters =
        {
            new JsonStringEnumConverter(JsonNamingPolicy.CamelCase, allowIntegerValues: false),
        },
    };

    private readonly ConcurrentDictionary<string, ServiceJob[]> snapshots = new(
        StringComparer.Ordinal
    );

    internal async Task<ServiceJob[]> ReadAsync(
        string shopId,
        IReadOnlyList<ServiceJob> fixture,
        CancellationToken cancellation
    )
    {
        if (snapshots.TryGetValue(shopId, out var existing))
        {
            return existing;
        }

        var input = JsonSerializer.SerializeToUtf8Bytes(
            new
            {
                query = "SELECT * FROM c WHERE c.shopId = @shop AND c.datasetId = @dataset",
                parameters = new[]
                {
                    new { name = "@shop", value = shopId },
                    new { name = "@dataset", value = Dataset },
                },
            }
        );
        var expected = fixture.ToDictionary(job => job.Id, StringComparer.Ordinal);
        var rows = new Dictionary<string, ServiceJob>(StringComparer.Ordinal);
        var tokens = new HashSet<string>(StringComparer.Ordinal);
        string? continuation = null;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        deadline.CancelAfter(TimeSpan.FromSeconds(12));
        try
        {
            for (var page = 0; page < MaxPages; page++)
            {
                using var reply = await cosmos.SendAsync(
                    Collection,
                    shopId,
                    HttpMethod.Post,
                    deadline.Token,
                    body: input,
                    query: true,
                    continuation: continuation
                );
                reply.EnsureSuccessStatusCode();
                using var document = JsonDocument.Parse(
                    await reply.Content.ReadAsByteArrayAsync(deadline.Token)
                );
                if (
                    !document.RootElement.TryGetProperty("Documents", out var records)
                    || records.ValueKind != JsonValueKind.Array
                )
                {
                    throw new MaintenanceStorageException();
                }
                foreach (var record in records.EnumerateArray())
                {
                    var job = record.Deserialize<ServiceJob>(Json);
                    if (
                        job is null
                        || job.ShopId != shopId
                        || !expected.TryGetValue(job.Id, out var seeded)
                        || !JsonElement.DeepEquals(
                            JsonSerializer.SerializeToElement(seeded, Json),
                            JsonSerializer.SerializeToElement(job, Json)
                        )
                        || !rows.TryAdd(job.Id, job)
                    )
                    {
                        throw new MaintenanceStorageException();
                    }
                }
                continuation = reply.Headers.TryGetValues("x-ms-continuation", out var values)
                    ? values.Single()
                    : null;
                if (string.IsNullOrEmpty(continuation))
                {
                    if (rows.Count != expected.Count)
                    {
                        throw new MaintenanceStorageException();
                    }
                    return snapshots.GetOrAdd(shopId, rows.Values.ToArray());
                }
                if (!tokens.Add(continuation))
                {
                    throw new MaintenanceStorageException();
                }
            }
        }
        catch (OperationCanceledException exception) when (!cancellation.IsCancellationRequested)
        {
            throw new MaintenanceStorageException(exception);
        }
        catch (Exception exception)
            when (exception is HttpRequestException or JsonException or InvalidOperationException)
        {
            throw new MaintenanceStorageException(exception);
        }
        throw new MaintenanceStorageException();
    }
}
