using System.Text.Json;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret.DashboardActions;
using DashboardPort.Features.Dashboard.Query;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal sealed partial class IntentExecutor(
    FilterCatalog catalog,
    BikeShareFixture fixture,
    IReadOnlyDictionary<string, string> literals
)
{
    internal Interpretation Apply(JsonElement plan, DashboardContext dashboard) =>
        Text(plan, "type") switch
        {
            "edit" => Edit(plan, dashboard),
            "read_only" => ReadOnly(plan, dashboard),
            "trip_lookup" => Lookup(plan, dashboard),
            "clarify" => Clarify(plan),
            _ => throw new JsonException("Unsupported dashboard intent."),
        };

    private Interpretation Edit(JsonElement plan, DashboardContext dashboard)
    {
        RequireShape(plan, "type", "steps");
        var query = dashboard.Query;
        var mode = dashboard.TrendMode;
        var actions = new List<DashboardAction>();
        var pending = new List<JsonElement>();

        bool Flush()
        {
            if (pending.Count == 0)
            {
                return true;
            }
            var update = ApplyFilters(query, pending);
            pending.Clear();
            if (update is null)
            {
                return false;
            }
            if (update.Filters != query.Filters)
            {
                query = query with { Filters = update.Filters, Page = 1 };
                actions.Add(new DashboardAction("set_filters") { Patch = update.Patch });
            }
            return true;
        }

        foreach (var step in Items(plan, "steps", 12))
        {
            var kind = Text(step, "kind");
            if (kind is "set_filter" or "clear_filter" or "set_literal")
            {
                pending.Add(step);
                continue;
            }
            if (!Flush())
            {
                return IncompatibleFilters();
            }
            switch (kind)
            {
                case "sort":
                    RequireShape(step, "kind", "sort");
                    var sort = Choice(step, "sort", IntentContract.Sorts);
                    if (sort != query.Sort)
                    {
                        query = query with { Sort = sort, Page = 1 };
                        actions.Add(new DashboardAction("set_sort") { Sort = sort });
                    }
                    break;
                case "page":
                case "next_page":
                case "previous_page":
                    var page = Page(step, kind, query.Page);
                    var matching = query.Filters.MatchingTrips(fixture).Count();
                    var maxPage = Math.Max(
                        1,
                        (matching + DashboardView.PageSize - 1) / DashboardView.PageSize
                    );
                    if (page < 1 || page > maxPage)
                    {
                        return Interpretation.Clarify($"Choose a page between 1 and {maxPage}.");
                    }
                    if (page != query.Page)
                    {
                        query = query with { Page = (uint)page };
                        actions.Add(new DashboardAction("set_page") { Page = (uint)page });
                    }
                    break;
                case "chart":
                    RequireShape(step, "kind", "mode");
                    var trendMode = Choice(step, "mode", IntentContract.TrendModes);
                    if (trendMode != mode)
                    {
                        mode = trendMode;
                        actions.Add(new DashboardAction("set_trend_mode") { Mode = mode });
                    }
                    break;
                default:
                    throw new JsonException("Unsupported dashboard action.");
            }
        }
        return Flush() ? Interpretation.Propose(actions) : IncompatibleFilters();
    }

    private static Interpretation Clarify(JsonElement plan)
    {
        RequireShape(plan, "type", "reason", "question");
        var reason = Choice(plan, "reason", IntentContract.ClarificationReasons);
        var question = Text(plan, "question").Trim();
        if (question.EnumerateRunes().Count() is < 1 or > 300)
        {
            throw new JsonException("Invalid clarification length.");
        }
        return reason == "out_of_scope"
            ? Interpretation.Unsupported("I can help with requests about this dashboard.")
            : Interpretation.Clarify(question);
    }

    private FilterUpdate? ApplyFilters(DashboardQuery query, IEnumerable<JsonElement> edits)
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

    private static Interpretation OpenTrip(uint id) =>
        Interpretation.Propose([new DashboardAction("open_trip") { TripId = id }]);

    private static Interpretation IncompatibleFilters() =>
        Interpretation.Clarify("Which filter values should I use together?");

    private static long Page(JsonElement step, string kind, uint current)
    {
        if (kind == "page")
        {
            RequireShape(step, "kind", "page");
            return Number(step, "page");
        }
        RequireShape(step, "kind");
        return (long)current + (kind == "next_page" ? 1 : -1);
    }

    private static JsonElement[] Items(JsonElement owner, string property, int maximum)
    {
        var value = owner.GetProperty(property);
        return value.ValueKind == JsonValueKind.Array && value.GetArrayLength() <= maximum
            ? value.EnumerateArray().ToArray()
            : throw new JsonException("Invalid dashboard step list.");
    }

    private static uint Number(JsonElement owner, string property)
    {
        var value = owner.GetProperty(property);
        return value.ValueKind == JsonValueKind.Number && value.TryGetUInt32(out var number)
            ? number
            : throw new JsonException("Invalid plan number.");
    }

    internal static string Text(JsonElement owner, string property) =>
        owner.ValueKind == JsonValueKind.Object
        && owner.TryGetProperty(property, out var value)
        && value.ValueKind == JsonValueKind.String
        && value.GetString() is { } text
            ? text
            : throw new JsonException("Missing plan string.");

    private static string Choice(JsonElement owner, string property, params string[] choices)
    {
        var value = Text(owner, property);
        return choices.Contains(value) ? value : throw new JsonException("Invalid plan value.");
    }

    internal static void RequireShape(JsonElement value, params string[] properties)
    {
        if (
            value.ValueKind != JsonValueKind.Object
            || !value
                .EnumerateObject()
                .Select(field => field.Name)
                .Order(StringComparer.Ordinal)
                .SequenceEqual(properties.Order(StringComparer.Ordinal))
        )
        {
            throw new JsonException("Unexpected dashboard plan fields.");
        }
    }

    private sealed record FilterUpdate(
        DashboardFilters Filters,
        IReadOnlyDictionary<string, object?> Patch
    );
}
