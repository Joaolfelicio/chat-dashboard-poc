using System.Globalization;
using System.Text.RegularExpressions;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret.DashboardActions;

namespace DashboardPort.Features.Assistant.Interpret;

internal static partial class TripInterpreter
{
    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    private const string PolitePrefix = @"(?:(?:(?:can|could|would)\s+you|please)\s+)?";
    private const string OpenPrefix =
        PolitePrefix + @"(?:open|inspect|pull\s+up|can\s+I\s+see)\s+(?:the\s+)?";
    private const string Ending = @"(?:,?\s+please)?[.!?]?$";
    private const string Ride = @"(?:trip|ride)";
    private const string Station = @"[a-z-]+(?:\s+[a-z-]+)*?";
    private const string Route =
        @"(?:from\s+(?<from>"
        + Station
        + @")(?:\s+to\s+(?<to>"
        + Station
        + @"))?"
        + @"|(?:to|that\s+(?:arrived|ended|finished)\s+at)\s+(?<to>"
        + Station
        + @"))";
    private const string Duration =
        @"(?:(?<hours>[0-9]+)\s*(?:hours?|hrs?|h)"
        + @"(?:\s+(?:and\s+)?(?<minutes>[0-9]+)\s*(?:minutes?|mins?|m))?"
        + @"|(?<minutes>[0-9]+)\s*(?:minutes?|mins?|m))";

    [GeneratedRegex(
        "^" + OpenPrefix + @"(?:" + Ride + @"\s+#?\s*|#\s*)(?<id>[0-9]+)" + Ending,
        Options
    )]
    private static partial Regex ByNumber();

    [GeneratedRegex(
        "^"
            + PolitePrefix
            + @"(?:reopen\s+(?:(?:that|the|last)\s+)?trip"
            + @"|open\s+(?:(?:that\s+one|that\s+trip|it)\s+again|(?:the\s+)?last\s+trip))"
            + Ending,
        Options
    )]
    private static partial Regex Reopen();

    private const string Ordinals = "first|second|third|fourth|fifth|sixth|seventh|eighth";
    private static readonly string[] OrdinalNames = Ordinals.Split('|');

    [GeneratedRegex(
        "^"
            + PolitePrefix
            + @"open\s+(?:that\s+trip|the\s+(?<ordinal>"
            + Ordinals
            + @")(?:\s+(?:one|trip|ride))?)"
            + Ending,
        Options
    )]
    private static partial Regex RankedReference();

    [GeneratedRegex(
        "^"
            + OpenPrefix
            + @"(?:longest\s+"
            + Ride
            + "|"
            + Ride
            + @"\s+(?:with\s+(?:the\s+)?longest\s+duration|that\s+took\s+(?:the\s+)?most\s+time))"
            + @"(?:\s+"
            + Route
            + @")?"
            + Ending,
        Options
    )]
    private static partial Regex Longest();

    [GeneratedRegex(
        "^"
            + OpenPrefix
            + @"(?:"
            + Ride
            + @"(?:\s+"
            + Route
            + @")?"
            + @"|(?<from>"
            + Station
            + @")\s+to\s+(?<to>"
            + Station
            + @")\s+"
            + Ride
            + @")"
            + @"\s+that\s+(?:took|lasted)\s+(?:exactly\s+)?"
            + Duration
            + Ending,
        Options
    )]
    private static partial Regex ExactDuration();

    internal static Interpretation? TryInterpret(InterpretRequest input, BikeShareFixture fixture)
    {
        if (input.Dashboard is not { } dashboard)
        {
            return null;
        }
        var message = input.Message.Trim();
        var ranked = RankedReference().Match(message);
        if (ranked.Success)
        {
            var place = ranked.Groups["ordinal"];
            var index =
                place.Success
                    ? Array.FindIndex(OrdinalNames, name =>
                        name.Equals(place.Value, StringComparison.OrdinalIgnoreCase)
                    )
                : dashboard.RankedTripIds.Length == 1 ? 0
                : -1;
            return index >= 0 && index < dashboard.RankedTripIds.Length
                ? Open(dashboard.RankedTripIds[index]) with
                {
                    ResolveLocally = true,
                }
                : Clarify(
                    "Which trip should I open? Give its position in the last ranking or enter a trip number."
                );
        }

        var number = ByNumber().Match(message);
        if (number.Success)
        {
            return TryNumber(number.Groups["id"].Value, out var id) && id > 0
                ? Open(id)
                : Clarify("Which trip number should I open?");
        }
        if (Reopen().IsMatch(message))
        {
            return (dashboard.LastOpenedTripId ?? dashboard.SelectedTripId) is { } last
                ? Open(last) with
                {
                    ResolveLocally = true,
                }
                : Clarify("Which trip should I reopen? Enter a trip number.");
        }
        var longest = Longest().Match(message);
        if (longest.Success)
        {
            return Lookup(fixture, dashboard.Query.Filters, longest, null);
        }
        var exact = ExactDuration().Match(message);
        if (!exact.Success)
        {
            return null;
        }
        var hours = exact.Groups["hours"].Success ? exact.Groups["hours"].Value : "0";
        var minutes = exact.Groups["minutes"].Success ? exact.Groups["minutes"].Value : "0";
        if (!TryNumber(hours, out var parsedHours) || !TryNumber(minutes, out var parsedMinutes))
        {
            return ClarifyDuration();
        }
        var total = (ulong)parsedHours * 60 + parsedMinutes;
        return total <= uint.MaxValue
            ? Lookup(fixture, dashboard.Query.Filters, exact, (uint)total)
            : ClarifyDuration();
    }

    private static Interpretation Lookup(
        BikeShareFixture fixture,
        DashboardFilters filters,
        Match criteria,
        uint? duration
    )
    {
        var departure = criteria.Groups["from"];
        var arrival = criteria.Groups["to"];
        var from = departure.Success ? fixture.FindStation(departure.Value) : filters.Station;
        var to = arrival.Success ? fixture.FindStation(arrival.Value) : filters.DestinationStation;
        if ((departure.Success && from is null) || (arrival.Success && to is null))
        {
            return Clarify("Choose one arrival station and, if needed, one departure station.");
        }
        var lookup = filters with
        {
            Station = from,
            DestinationStation = to,
            MinDurationMinutes = duration ?? filters.MinDurationMinutes,
        };
        var matches = lookup.MatchingTrips(fixture);
        var candidates = duration is { } exact
            ? matches.Where(trip => trip.DurationMinutes == exact).OrderBy(trip => trip.Id)
            : matches.OrderByDescending(trip => trip.DurationMinutes).ThenBy(trip => trip.Id);
        var firstTwo = candidates.Take(2).ToArray();
        if (firstTwo.Length == 0)
        {
            return Clarify(
                "No trips matched that description. Try a different route or duration, or enter a trip number."
            );
        }
        if (firstTwo.Length == 2 && firstTwo[0].DurationMinutes == firstTwo[1].DurationMinutes)
        {
            return Clarify(
                $"Multiple trips match, including #{firstTwo[0].Id} and #{firstTwo[1].Id}. Which trip number should I open?"
            );
        }
        return Open(firstTwo[0].Id) with
        {
            DecisionProposal = new
            {
                kind = "lookup_trip",
                filters = lookup,
                exactDurationMinutes = duration,
            },
        };
    }

    private static bool TryNumber(string text, out uint number) =>
        uint.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out number);

    private static Interpretation Open(uint tripId) =>
        Interpretation.Propose([new DashboardAction("open_trip") { TripId = tripId }]);

    private static Interpretation ClarifyDuration() =>
        Clarify("Enter an exact duration in minutes or the trip number.");

    private static Interpretation Clarify(string message) => Interpretation.Clarify(message);
}
