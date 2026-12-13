using System.Globalization;
using System.Text.RegularExpressions;
using DashboardPort.Data;

namespace DashboardPort.Features.Assistant.Interpret.ReadOnly;

internal static partial class ReadOnlyAnswer
{
    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    private const int MaxRankedTrips = 8;
    private const string Number = "one|two|three|four|five|six|seven|eight";
    private const string Question =
        @"how|what|which|when|where|why|who|did|does|were\s+there|was|compare|count";
    private static readonly string[] NumberNames = Number.Split('|');

    [GeneratedRegex(
        @"^(?:for\s+(?:these|the\s+same)\s+dates,\s*)?(?:please\s+|(?:can\s+you\s+|could\s+you\s+)?(?:tell|show)\s+me\s+)?",
        Options
    )]
    private static partial Regex Courtesy();

    [GeneratedRegex(
        @"^(?:and\s+)?(?:how\s+many|count(?:\s+the)?)\s+(?:trips?|rides?|of\s+(?:these|those))\b(?<scope>.*)$",
        Options
    )]
    private static partial Regex Count();

    [GeneratedRegex(
        @"^(?:what\s+(?:are|were|is|was)(?:\s+the)?|how\s+long\s+was\s+the|which\s+was\s+the|list(?:\s+the)?|show(?:\s+me)?(?:\s+the)?)\s+"
            + @"(?:(?:top\s+)?(?<limit>[0-9]+|"
            + Number
            + @")\s+)?longest\s+(?:(?<bike>classic|e-bike)\s+)?(?:trips?|rides?)\b(?<scope>.*)$",
        Options
    )]
    private static partial Regex Rank();

    [GeneratedRegex(
        @"^(?:compare\s+(?:trip|ride)\s+counts?\s+(?:on\s+)?|were\s+there\s+more\s+(?:trips|rides)\s+on\s+)"
            + @"(?:weekdays\s+(?:and|or|vs\.?|versus)\s+weekends|weekends\s+(?:and|or|vs\.?|versus)\s+weekdays)\b(?<scope>.*)$",
        Options
    )]
    private static partial Regex CompareDays();

    [GeneratedRegex(
        @"^did\s+more\s+(?:trips|rides)\s+(?:start|depart)\s+(?:at|from)\s+(?<first>"
            + FilterCriteria.Station
            + @")\s+or\s+(?<second>"
            + FilterCriteria.Station
            + @")\b(?<scope>.*?)(?:\?\s+by\s+how\s+many)?$",
        Options
    )]
    private static partial Regex CompareStations();

    [GeneratedRegex(@"^(?:and\s+)?(?:" + Question + @")\b", Options)]
    private static partial Regex UnhandledQuestion();

    [GeneratedRegex(@"\b(?:biggest|busiest|busier)\b", Options)]
    private static partial Regex AmbiguousMetric();

    [GeneratedRegex(@".+\b(?:then|and)\s+(?:" + Question + @")\b", Options)]
    private static partial Regex MixedRequest();

    internal static Interpretation? TryInterpret(InterpretRequest input, BikeShareFixture fixture)
    {
        if (input.Dashboard is not { } context)
        {
            return null;
        }
        var question = Courtesy().Replace(input.Message.Trim().TrimEnd('.', '?', '!'), "", 1);
        if (MixedRequest().IsMatch(PromptText.WithoutQuotedText(question)))
        {
            return Clarify("Ask the question separately from dashboard changes.");
        }
        var matching = Count().Match(question);
        var operation = Operation.Count;
        if (!matching.Success)
        {
            matching = Rank().Match(question);
            operation = Operation.Longest;
        }
        if (!matching.Success)
        {
            matching = CompareDays().Match(question);
            operation = Operation.CompareDays;
        }
        if (!matching.Success)
        {
            matching = CompareStations().Match(question);
            operation = Operation.CompareStations;
        }
        if (!matching.Success)
        {
            if (!UnhandledQuestion().IsMatch(question))
            {
                return null;
            }
            if (AmbiguousMetric().IsMatch(question))
            {
                return Clarify(
                    "What should I compare? For station activity, you can ask which station had more departures."
                );
            }
            return Interpretation.Unsupported(
                "I can answer trip counts, longest rides, and comparisons by departure station or weekday versus weekend."
            );
        }

        var limit = 1;
        if (matching.Groups["limit"] is { Success: true } quantity)
        {
            limit = int.TryParse(
                quantity.Value,
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var parsed
            )
                ? parsed
                : Array.FindIndex(NumberNames, name =>
                    name.Equals(quantity.Value, StringComparison.OrdinalIgnoreCase)
                ) + 1;
            if (limit is < 1 or > MaxRankedTrips)
            {
                return Clarify("How many trips should I list? Choose one to eight.");
            }
        }

        var bike = matching.Groups["bike"].Success
            ? matching.Groups["bike"].Value.ToLowerInvariant()
            : null;
        var scope = FilterCriteria.Parse(matching.Groups["scope"].Value, fixture, bike);
        if (scope is null)
        {
            return Clarify(
                "Which results should I use? You can name a route, date range, day, or bike type."
            );
        }
        if (scope.AllTrips && scope.WithinView)
        {
            return Clarify("Should I use this view or the full dataset?");
        }
        if (
            (
                operation == Operation.CompareDays
                && (scope.Patch.DayOfWeek is not null || scope.Patch.DayType is not null)
            ) || (operation == Operation.CompareStations && scope.Patch.Station is not null)
        )
        {
            return Clarify("Which groups should I use for this question?");
        }
        var active = context.Query.Filters;
        var effective = scope.Apply(active);
        if (effective.DateFrom > effective.DateTo)
        {
            return Clarify("Start date must be on or before end date.");
        }
        if (scope.WithinView && ReplacesFilters(active, effective, operation))
        {
            return Clarify(
                "The requested criteria conflict with this view. Should I use the current filters or look outside this view?"
            );
        }
        var current = active == effective && !scope.AllTrips;
        switch (operation)
        {
            case Operation.Count:
                var count = effective.MatchingTrips(fixture).Count();
                return Answer(
                    fixture,
                    effective,
                    current,
                    $"{count} {(count == 1 ? "trip" : "trips")} matched."
                );
            case Operation.Longest:
                return Ranked(fixture, effective, current, limit);
            case Operation.CompareDays:
                var dayBasis = effective with { DayOfWeek = null, DayType = null };
                return Answer(
                    fixture,
                    dayBasis,
                    current && dayBasis == effective,
                    Compare(
                        "Weekdays",
                        (dayBasis with { DayType = "weekday" }).MatchingTrips(fixture).Count(),
                        "Weekends",
                        (dayBasis with { DayType = "weekend" }).MatchingTrips(fixture).Count()
                    ),
                    "compare_day_types"
                );
            case Operation.CompareStations:
                var first = fixture.FindStation(matching.Groups["first"].Value);
                var second = fixture.FindStation(matching.Groups["second"].Value);
                if (first is null || second is null || first == second)
                {
                    return Clarify("Choose two different departure stations to compare.");
                }
                var stationBasis = effective with { Station = null };
                return Answer(
                    fixture,
                    stationBasis,
                    current && stationBasis == effective,
                    Compare(
                        fixture.StationsById[first].Name,
                        (stationBasis with { Station = first }).MatchingTrips(fixture).Count(),
                        fixture.StationsById[second].Name,
                        (stationBasis with { Station = second }).MatchingTrips(fixture).Count()
                    ),
                    "compare_departures",
                    new[] { first, second }
                );
            default:
                throw new InvalidOperationException("Unknown read-only operation.");
        }
    }

    private static bool ReplacesFilters(
        DashboardFilters active,
        DashboardFilters effective,
        Operation operation
    ) =>
        (active.DateFrom is { } from && (effective.DateFrom is null || effective.DateFrom < from))
        || (active.DateTo is { } to && (effective.DateTo is null || effective.DateTo > to))
        || (
            active.Station is not null
            && (active.Station != effective.Station || operation == Operation.CompareStations)
        )
        || (
            active.DestinationStation is not null
            && active.DestinationStation != effective.DestinationStation
        )
        || (
            active.DayOfWeek is not null
            && (active.DayOfWeek != effective.DayOfWeek || operation == Operation.CompareDays)
        )
        || (
            active.DayType is not null
            && (active.DayType != effective.DayType || operation == Operation.CompareDays)
        )
        || (active.BikeType is not null && active.BikeType != effective.BikeType);

    private static Interpretation Ranked(
        BikeShareFixture fixture,
        DashboardFilters filters,
        bool current,
        int limit
    )
    {
        var trips = filters
            .MatchingTrips(fixture)
            .OrderByDescending(trip => trip.DurationMinutes)
            .ThenBy(trip => trip.Id)
            .Take(limit)
            .Select(fixture.ToRow)
            .ToArray();
        if (trips.Length == 0)
        {
            return Answer(
                fixture,
                filters,
                current,
                "No trips matched.",
                "rank_by_duration",
                limit
            );
        }
        var rows = trips.Select(
            (trip, index) =>
                $"{index + 1}. Trip #{trip.Id} · {trip.DurationMinutes} min · {trip.OriginStation} → {trip.DestinationStation}"
        );
        return Interpretation.Answer(
            DescribeScope(fixture, filters, current)
                + ".\nLongest by duration\n"
                + string.Join('\n', rows),
            trips.Select(trip => trip.Id).ToArray()
        ) with
        {
            DecisionProposal = new
            {
                kind = "read_only_answer",
                operation = "rank_by_duration",
                filters,
                limit,
            },
        };
    }

    internal static string Compare(string left, int first, string right, int second)
    {
        if (first == second)
        {
            return $"{left} and {right} tied at {first} trips each.";
        }
        var winner = first > second ? left : right;
        return $"{left} had {first} trips. {right} had {second} trips. {winner} had {Math.Abs(first - second)} more.";
    }

    private static Interpretation Answer(
        BikeShareFixture fixture,
        DashboardFilters filters,
        bool current,
        string result,
        string operation = "count",
        object? arguments = null
    ) =>
        Interpretation.Answer(DescribeScope(fixture, filters, current) + ".\n" + result) with
        {
            DecisionProposal = new
            {
                kind = "read_only_answer",
                operation,
                filters,
                arguments,
            },
        };

    private static Interpretation Clarify(string message) => Interpretation.Clarify(message);

    internal static string DescribeScope(
        BikeShareFixture fixture,
        DashboardFilters filters,
        bool current
    )
    {
        var parts = new List<string>();
        static string Date(DateOnly date) =>
            date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        switch (filters.DateFrom, filters.DateTo)
        {
            case ({ } from, { } to):
                parts.Add(from == to ? Date(from) : $"{Date(from)} through {Date(to)}");
                break;
            case ({ } from, null):
                parts.Add($"from {Date(from)}");
                break;
            case (null, { } to):
                parts.Add($"through {Date(to)}");
                break;
        }
        if (filters.Station is { } station)
        {
            parts.Add(
                "departing "
                    + (
                        station == "downtown"
                            ? "Downtown stations"
                            : fixture.StationsById[station].Name
                    )
            );
        }
        if (filters.DestinationStation is { } destination)
        {
            parts.Add("arriving at " + fixture.StationsById[destination].Name);
        }
        if (filters.DayType is { } dayType)
        {
            parts.Add(dayType + "s");
        }
        if (filters.DayOfWeek is { } day)
        {
            parts.Add(day + "s");
        }
        if (filters.BikeType is { } bike)
        {
            parts.Add(bike == "classic" ? "Classic" : "E-bike");
        }
        if (filters.MinDurationMinutes is { } minutes)
        {
            parts.Add($"at least {minutes} min");
        }
        if (filters.Text?.Trim() is { Length: > 0 } text)
        {
            parts.Add($"text matching “{text}”");
        }
        if (parts.Count == 0)
        {
            return "Across all trips in the dataset";
        }
        var label = current ? "Using the dashboard’s current filters" : "Using a separate query";
        return $"{label} ({string.Join(", ", parts)})";
    }

    private enum Operation
    {
        Count,
        Longest,
        CompareDays,
        CompareStations,
    }
}
