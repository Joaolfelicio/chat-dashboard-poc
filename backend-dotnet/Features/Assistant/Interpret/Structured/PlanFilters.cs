using System.Text.Json;
using DashboardPort.Data;
using DashboardPort.Features.Dashboard.Query;
using static DashboardPort.Features.Assistant.Interpret.Structured.PlanJson;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal sealed class PlanFilters(
    FilterCatalog catalog,
    BikeShareFixture fixture,
    IReadOnlyDictionary<string, string> literals
)
{
    internal DashboardFilters? Resolve(JsonElement query, DashboardContext dashboard)
    {
        var baseline = Text(query, "scope") switch
        {
            "current_view" => dashboard.Query.Filters,
            "all_trips" => new DashboardFilters(),
            "previous_count" when dashboard.PreviousCountFilters is { } filters => filters,
            _ => throw new JsonException("Unavailable query scope."),
        };
        return Apply(
            dashboard.Query with
            {
                Filters = baseline,
            },
            Items(query, "overrides", catalog.Fields.Count)
        )?.Filters;
    }

    internal FilterUpdate? Apply(DashboardQuery query, IEnumerable<JsonElement> edits)
    {
        var next = FilterCatalog.Values(query.Filters);
        var patch = new Dictionary<string, object?>();
        foreach (var edit in edits)
        {
            var field = Text(edit, "field");
            if (!catalog.Fields.ContainsKey(field) || patch.ContainsKey(field))
            {
                throw new JsonException("Unknown or repeated filter field.");
            }
            JsonElement value;
            switch (Text(edit, "kind"))
            {
                case "clear_filter":
                    RequireShape(edit, "kind", "field");
                    next.Remove(field);
                    patch.Add(field, null);
                    continue;
                case "set_filter":
                    RequireShape(edit, "kind", "field", "value");
                    if (field == "text" && literals.Count > 0)
                    {
                        throw new JsonException("Use the literal reference for a quoted search.");
                    }
                    value = catalog.ParseValue(field, edit.GetProperty("value"));
                    break;
                case "set_literal":
                    RequireShape(edit, "kind", "field", "ref");
                    if (!literals.TryGetValue(Text(edit, "ref"), out var literal))
                    {
                        throw new JsonException("Unknown literal reference.");
                    }
                    if (catalog.ResolveLiteral(field, literal) is not { } resolved)
                    {
                        return null;
                    }
                    value = resolved;
                    break;
                default:
                    throw new JsonException("Unsupported filter operation.");
            }
            next[field] = value;
            // The HTTP response is serialized after the provider document has been disposed.
            patch.Add(field, value.Clone());
        }
        var filters = FilterCatalog.Read(next);
        var validated = query with { Filters = filters };
        return
            validated.InvalidReason(fixture) is null
            && (
                filters.DayOfWeek is null
                || filters.MatchesDay(Enum.Parse<DayOfWeek>(filters.DayOfWeek, ignoreCase: true))
            )
            ? new FilterUpdate(filters, patch)
            : null;
    }

    internal sealed record FilterUpdate(
        DashboardFilters Filters,
        IReadOnlyDictionary<string, object?> Patch
    );
}
