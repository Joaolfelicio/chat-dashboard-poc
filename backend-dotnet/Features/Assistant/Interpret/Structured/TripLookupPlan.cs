using System.Text.Json;
using DashboardPort.Data;
using static DashboardPort.Features.Assistant.Interpret.Structured.PlanJson;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal enum TripSelection
{
    Unique,
    Longest,
    Shortest,
}

internal abstract record TripLookupPlan
{
    internal sealed record ById(uint Id) : TripLookupPlan;

    internal sealed record Ranked(uint Position) : TripLookupPlan;

    internal sealed record Last : TripLookupPlan;

    internal sealed record Match(DashboardFilters? Filters, uint? Minutes, TripSelection Selection)
        : TripLookupPlan;

    internal static TripLookupPlan Decode(
        JsonElement plan,
        FilterCatalog catalog,
        PlanFilters filters,
        DashboardContext dashboard
    )
    {
        RequireShape(plan, "type", "selector");
        var selector = plan.GetProperty("selector");
        switch (Text(selector, "kind"))
        {
            case "trip":
                RequireShape(selector, "kind", "tripId");
                var id = Number(selector, "tripId");
                if (id == 0)
                {
                    throw new JsonException("Trip ID must be positive.");
                }
                return new ById(id);
            case "ranked_trip":
                RequireShape(selector, "kind", "position");
                return new Ranked(Number(selector, "position"));
            case "last_trip":
                RequireShape(selector, "kind");
                return new Last();
            case "lookup":
                RequireShape(selector, "kind", "departure", "arrival", "minutes");
                var route = new DashboardFilters
                {
                    Station = catalog
                        .ParseValue("station", selector.GetProperty("departure"))
                        .GetString(),
                    DestinationStation = catalog
                        .ParseValue("destinationStation", selector.GetProperty("arrival"))
                        .GetString(),
                };
                return new Match(route, Number(selector, "minutes"), TripSelection.Unique);
            case "match":
                RequireShape(selector, "kind", "scope", "overrides", "minutes", "selection");
                var minutes =
                    selector.GetProperty("minutes").ValueKind == JsonValueKind.Null
                        ? (uint?)null
                        : Number(selector, "minutes");
                var selection = Text(selector, "selection") switch
                {
                    "unique" => TripSelection.Unique,
                    "longest" => TripSelection.Longest,
                    "shortest" => TripSelection.Shortest,
                    _ => throw new JsonException("Invalid plan value."),
                };
                return new Match(filters.Resolve(selector, dashboard), minutes, selection);
            default:
                throw new JsonException("Unsupported trip selector.");
        }
    }
}
