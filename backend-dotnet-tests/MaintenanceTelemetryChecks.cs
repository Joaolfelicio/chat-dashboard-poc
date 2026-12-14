using System.Text.Json;
using DashboardPort.Features.Analytics.RecordInteraction;
using DashboardPort.Http;
using static MaintenanceFixtureChecks;

internal static class MaintenanceTelemetryChecks
{
    internal static void Run()
    {
        var sample = new AdoptionEvent
        {
            InteractionId = Guid.NewGuid(),
            SessionId = Guid.NewGuid(),
            OccurredAt = "2026-06-18T16:00:00Z",
            TemplateId = "fleet-maintenance",
            Source = "ui",
            ActionKinds = ["set_filters", "set_sort"],
            Operations =
            [
                new("set_filters", "assignee") { Mode = "equals" },
                new("set_sort", "dueDate") { Mode = "ascending" },
            ],
        };
        var valid = sample.Normalize()!;
        var serialized = JsonSerializer.SerializeToElement(valid, JsonSerializerOptions.Web);
        RequireFleet(
            serialized
                .GetProperty("operations")[0]
                .EnumerateObject()
                .Select(property => property.Name)
                .ToHashSet()
                .SetEquals(["kind", "field", "mode"]),
            "Fleet adoption carries approved metadata only."
        );
        RequireFleet(
            valid.SameMetadata(valid with { })
                && !valid.SameMetadata(valid with { Source = "chat" }),
            "Retries are idempotent, but incompatible metadata is not."
        );
        RequireFleet(
            (sample with { Operations = [] }).Normalize() is null,
            "Do not record a no-op as a committed change."
        );
        RequireFleet(
            (
                sample with
                {
                    Operations = [new("set_filters", "private-marker") { Mode = "equals" }],
                }
            ).Normalize()
                is null,
            "Disallow text in field identifiers."
        );
        RequireFleet(
            (sample with { TemplateId = "bike-share" }).Normalize() is null,
            "Keep the Bike event contract separate."
        );
        try
        {
            JsonRequest.Decode<FleetAdoptionOperation>(
                JsonSerializer.SerializeToElement(
                    new
                    {
                        kind = "set_filters",
                        field = "assignee",
                        mode = "equals",
                        value = "private-marker",
                    }
                )
            );
            throw new InvalidOperationException(
                "Raw values must not be accepted on a Fleet adoption operation."
            );
        }
        catch (JsonException)
        {
            // HTTP uses the same strict decoder.
        }
    }
}
