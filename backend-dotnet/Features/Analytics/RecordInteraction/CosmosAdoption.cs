using System.Net;
using System.Text.Json;
using DashboardPort.Infrastructure;

namespace DashboardPort.Features.Analytics.RecordInteraction;

internal sealed class CosmosAdoption(CosmosDocuments cosmos, string pilotId) : IAdoptionStore
{
    internal static CosmosAdoption FromConfig(IConfiguration config, CosmosDocuments cosmos)
    {
        if (string.IsNullOrWhiteSpace(config["PILOT_ID"]))
        {
            throw new InvalidOperationException("Configure the Cosmos adoption pilot partition.");
        }
        return new CosmosAdoption(cosmos, config["PILOT_ID"]!);
    }

    public async Task<RecordOutcome> RecordAsync(
        AdoptionEvent interaction,
        CancellationToken cancellation
    )
    {
        try
        {
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
            deadline.CancelAfter(TimeSpan.FromSeconds(12));

            var id = interaction.InteractionId.ToString("D");
            var document = JsonSerializer
                .SerializeToNode(interaction, JsonSerializerOptions.Web)!
                .AsObject();
            document["id"] = id;
            document["pilotId"] = pilotId;

            using var create = await cosmos.SendAsync(
                "adoption",
                pilotId,
                HttpMethod.Post,
                deadline.Token,
                body: JsonSerializer.SerializeToUtf8Bytes(document)
            );
            if (create.StatusCode == HttpStatusCode.Created)
            {
                return RecordOutcome.Recorded;
            }
            if (create.StatusCode != HttpStatusCode.Conflict)
            {
                return RecordOutcome.Unavailable;
            }
            // A competing writer may have won. Read the winner before accepting the replay.
            using var existing = await cosmos.SendAsync(
                "adoption",
                pilotId,
                HttpMethod.Get,
                deadline.Token,
                id: id
            );
            if (existing.StatusCode != HttpStatusCode.OK)
            {
                return RecordOutcome.Unavailable;
            }
            using var body = JsonDocument.Parse(
                await existing.Content.ReadAsByteArrayAsync(deadline.Token)
            );
            var root = body.RootElement;
            if (
                root.ValueKind != JsonValueKind.Object
                || !root.TryGetProperty("id", out var storedId)
                || storedId.ValueKind != JsonValueKind.String
                || storedId.GetString() != id
                || !root.TryGetProperty("pilotId", out var partition)
                || partition.ValueKind != JsonValueKind.String
                || partition.GetString() != pilotId
                || root.Deserialize<AdoptionEvent>(JsonSerializerOptions.Web)?.Normalize()
                    is not { } prior
                || prior.InteractionId != interaction.InteractionId
            )
            {
                return RecordOutcome.Unavailable;
            }
            return prior.SameMetadata(interaction)
                ? RecordOutcome.Recorded
                : RecordOutcome.Conflict;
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
}
