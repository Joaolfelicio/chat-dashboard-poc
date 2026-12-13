using System.Text.Json;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret.ReadOnly;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal sealed partial class IntentExecutor
{
    private Interpretation ReadOnly(JsonElement plan, DashboardContext dashboard)
    {
        RequireShape(plan, "type", "query");
        var query = plan.GetProperty("query");
        var operation = Text(query, "operation");
        switch (operation)
        {
            case "count":
                RequireShape(query, "operation", "scope", "overrides");
                break;
            case "compare_counts":
                RequireShape(query, "operation", "scope", "overrides", "groups");
                break;
            case "rank_duration":
                RequireShape(query, "operation", "scope", "overrides", "order", "limit");
                break;
            default:
                throw new JsonException("Unsupported read-only operation.");
        }
        if (ResolveFilters(query, dashboard) is not { } filters)
        {
            return IncompatibleFilters();
        }
        return operation switch
        {
            "count" => Count(filters),
            "compare_counts" => CompareGroups(filters, query.GetProperty("groups")),
            "rank_duration" => Rank(filters, query, dashboard),
            _ => throw new JsonException("Unsupported read-only operation."),
        };
    }

    private DashboardFilters? ResolveFilters(JsonElement query, DashboardContext dashboard)
    {
        var baseline = Text(query, "scope") switch
        {
            "current_view" => dashboard.Query.Filters,
            "all_trips" => new DashboardFilters(),
            "previous_count" when dashboard.PreviousCountFilters is { } filters => filters,
            _ => throw new JsonException("Unavailable query scope."),
        };
        return ApplyFilters(
            dashboard.Query with
            {
                Filters = baseline,
            },
            Items(query, "overrides", catalog.Fields.Count)
        )?.Filters;
    }

    private Interpretation Count(DashboardFilters filters)
    {
        var total = filters.MatchingTrips(fixture).Count();
        return Interpretation.Answer(
            total == 1 ? "1 trip matches those filters." : $"{total} trips match those filters."
        ) with
        {
            CountFilters = filters,
        };
    }

    private Interpretation Rank(
        DashboardFilters filters,
        JsonElement query,
        DashboardContext dashboard
    )
    {
        var order = Choice(query, "order", IntentContract.DurationOrders);
        var limit = Number(query, "limit");
        if (limit is < 1 or > IntentContract.RankLimit)
        {
            return Interpretation.Clarify("How many trips should I list? Choose one to eight.");
        }
        var matching = filters.MatchingTrips(fixture);
        var ordered =
            order == "longest"
                ? matching.OrderByDescending(trip => trip.DurationMinutes)
                : matching.OrderBy(trip => trip.DurationMinutes);
        var rows = ordered.ThenBy(trip => trip.Id).Take((int)limit).Select(fixture.ToRow).ToArray();
        var scope = ReadOnlyAnswer.DescribeScope(
            fixture,
            filters,
            filters == dashboard.Query.Filters
        );
        if (rows.Length == 0)
        {
            return Interpretation.Answer(scope + ".\nNo trips matched.", []);
        }
        var lines = rows.Select(
            (trip, index) =>
                $"{index + 1}. Trip #{trip.Id} · {trip.DurationMinutes} min · {trip.OriginStation} → {trip.DestinationStation}"
        );
        var heading = order == "longest" ? "Longest by duration" : "Shortest by duration";
        return Interpretation.Answer(
            $"{scope}.\n{heading}\n" + string.Join('\n', lines),
            rows.Select(trip => trip.Id).ToArray()
        );
    }

    private Interpretation CompareGroups(DashboardFilters filters, JsonElement groups)
    {
        RequireShape(groups, "field", "left", "right");
        var field = Choice(groups, "field", IntentContract.ComparisonFields);
        var labels = catalog.Fields[field].Choices!;
        var left = GroupValue(groups, "left", field, labels);
        var right = GroupValue(groups, "right", field, labels);
        if (left is null || right is null || left == right)
        {
            return Interpretation.Clarify("Choose two different known values to compare.");
        }

        var basis = FilterCatalog.Values(filters);
        basis.Remove(field);
        if (field is "dayType" or "dayOfWeek")
        {
            basis.Remove("dayType");
            basis.Remove("dayOfWeek");
        }
        var shared = FilterCatalog.Read(basis);
        int CountGroup(string value)
        {
            basis[field] = JsonSerializer.SerializeToElement(value);
            return FilterCatalog.Read(basis).MatchingTrips(fixture).Count();
        }

        var scope = ReadOnlyAnswer.DescribeScope(fixture, shared, current: false);
        return Interpretation.Answer(
            scope
                + ".\n"
                + ReadOnlyAnswer.Compare(
                    GroupLabel(field, left),
                    CountGroup(left),
                    GroupLabel(field, right),
                    CountGroup(right)
                )
        );
    }

    private string? GroupValue(
        JsonElement groups,
        string key,
        string field,
        IReadOnlyDictionary<string, string> choices
    )
    {
        var value = Text(groups, key);
        if (literals.TryGetValue(value, out var literal))
        {
            return catalog.ResolveLiteral(field, literal)?.GetString();
        }
        return choices.ContainsKey(value)
            ? value
            : throw new JsonException("Unknown comparison value.");
    }

    private string GroupLabel(string field, string value) =>
        (field, value) switch
        {
            ("dayType", "weekday") => "Weekdays",
            ("dayType", "weekend") => "Weekends",
            ("bikeType", "classic") => "Classic bikes",
            ("bikeType", "e-bike") => "E-bikes",
            _ => catalog.Fields[field].Choices![value],
        };

    private Interpretation Lookup(JsonElement plan, DashboardContext dashboard)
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
                return OpenKnownTrip(id);
            case "ranked_trip":
                RequireShape(selector, "kind", "position");
                var position = Number(selector, "position");
                return position > 0 && position <= dashboard.RankedTripIds.Length
                    ? OpenKnownTrip(dashboard.RankedTripIds[position - 1])
                    : Interpretation.Clarify("Which trip from the ranked results should I open?");
            case "last_trip":
                RequireShape(selector, "kind");
                return (dashboard.SelectedTripId ?? dashboard.LastOpenedTripId) is { } last
                    ? OpenKnownTrip(last)
                    : Interpretation.Clarify("Which trip should I open?");
            case "lookup":
                RequireShape(selector, "kind", "departure", "arrival", "minutes");
                var departure = catalog
                    .ParseValue("station", selector.GetProperty("departure"))
                    .GetString();
                var arrival = catalog
                    .ParseValue("destinationStation", selector.GetProperty("arrival"))
                    .GetString();
                return FindTrip(
                    new DashboardFilters { Station = departure, DestinationStation = arrival },
                    Number(selector, "minutes"),
                    "unique"
                );
            case "match":
                RequireShape(selector, "kind", "scope", "overrides", "minutes", "selection");
                var minutes =
                    selector.GetProperty("minutes").ValueKind == JsonValueKind.Null
                        ? (uint?)null
                        : Number(selector, "minutes");
                var selection = Choice(selector, "selection", "unique", "longest", "shortest");
                return ResolveFilters(selector, dashboard) is { } filters
                    ? FindTrip(filters, minutes, selection)
                    : IncompatibleFilters();
            default:
                throw new JsonException("Unsupported trip selector.");
        }
    }

    private Interpretation FindTrip(DashboardFilters filters, uint? minutes, string selection)
    {
        var matching = filters
            .MatchingTrips(fixture)
            .Where(trip => minutes is null || trip.DurationMinutes == minutes);
        var candidates = selection switch
        {
            "longest" => matching.OrderByDescending(trip => trip.DurationMinutes),
            "shortest" => matching.OrderBy(trip => trip.DurationMinutes),
            _ => matching,
        };
        var trips = candidates.Take(2).ToArray();
        return trips.Length switch
        {
            0 => Interpretation.Clarify(
                "I found no trips matching those details. Which trip should I open?"
            ),
            1 => OpenTrip(trips[0].Id),
            _ when selection != "unique" && trips[0].DurationMinutes != trips[1].DurationMinutes =>
                OpenTrip(trips[0].Id),
            _ => Interpretation.Clarify(
                "More than one trip matches those details. Can you give a date, route, duration, or trip ID?"
            ),
        };
    }

    private Interpretation OpenKnownTrip(uint id) =>
        fixture.FindTrip(id) is null
            ? Interpretation.Clarify($"Trip #{id} is unavailable. Which trip should I open?")
            : OpenTrip(id);
}
