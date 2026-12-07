using System.Globalization;
using System.Text.RegularExpressions;
using DashboardPort.Data;

namespace DashboardPort.Features.Assistant.Interpret;

internal sealed partial record FilterCriteria(
    DashboardFilters Patch,
    bool AllTrips,
    bool WithinView
)
{
    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    internal const string Station = @"central|market|union|riverside|west[ -]park|lakeside";
    private const string Departure = Station + @"|downtown(?:\s+stations?)?";
    private const string Day = @"monday|tuesday|wednesday|thursday|friday|saturday|sunday";
    private const string Month =
        @"january|february|march|april|may|june|july|august|september|october|november|december";
    private const string IsoDate = @"[0-9]{4}-[0-9]{2}-[0-9]{2}";

    [GeneratedRegex(
        @"\G(?:\s+|[,?]|(?:are\s+there|were\s+there|are|were|went|go|going|rode|happened|occurred|and)\b"
            + @"|(?<full>(?:across|among|for|in)\s+all\s+(?:trips|rides)|(?:across|in)\s+the\s+(?:whole|entire)\s+dataset)\b"
            + @"|(?<view>(?:in|from|among)\s+(?:this\s+view|these\s+results|the\s+current\s+(?:view|results)|those\s+results))\b"
            + @"|(?:from|left|(?:start(?:ed|ing)?|depart(?:ed|ing)?)\s+(?:at|from))\s+(?:the\s+)?(?<departure>"
            + Departure
            + @")(?:\s+station)?\b"
            + @"|(?:to|(?:arriv(?:ed|ing)?|end(?:ed|ing)?|finish(?:ed|ing)?)\s+(?:at|in))\s+(?:the\s+)?(?<arrival>"
            + Station
            + @")(?:\s+station)?\b"
            + @"|(?:on\s+)?(?<day>"
            + Day
            + @")s?\b"
            + @"|(?:on\s+)?(?<dayType>weekday|weekend)s?\b"
            + @"|(?:on\s+)?(?<bike>classic|e-bike)(?:\s+bikes?)?\b"
            + @"|(?:on|in|during)\s+(?<month>"
            + Month
            + @")(?:\s+(?<firstDay>[0-9]{1,2})(?:\s*[-–—]\s*(?<lastDay>[0-9]{1,2}))?)?\b"
            + @"|(?<dateStart>on|from)\s+(?<fromDate>"
            + IsoDate
            + @")(?:\s+(?:through|to)\s+(?<toDate>"
            + IsoDate
            + @"))?\b)",
        Options
    )]
    private static partial Regex ScopeToken();

    internal static FilterCriteria? Parse(string text, BikeShareFixture fixture, string? bike)
    {
        var patch = new DashboardFilters { BikeType = bike };
        var allTrips = false;
        var withinView = false;
        for (var offset = 0; offset < text.Length; )
        {
            var token = ScopeToken().Match(text, offset);
            if (!token.Success)
            {
                return null;
            }
            offset += token.Length;

            if (token.Groups["full"].Success)
            {
                allTrips = true;
            }
            else if (token.Groups["view"].Success)
            {
                withinView = true;
            }
            else if (token.Groups["departure"] is { Success: true } departure)
            {
                var station = departure.Value.StartsWith(
                    "downtown",
                    StringComparison.OrdinalIgnoreCase
                )
                    ? "downtown"
                    : fixture.FindStation(departure.Value);
                if (station is null || (patch.Station is { } previous && station != previous))
                {
                    return null;
                }
                patch = patch with { Station = station };
            }
            else if (token.Groups["arrival"] is { Success: true } arrival)
            {
                var station = fixture.FindStation(arrival.Value);
                if (
                    station is null
                    || (patch.DestinationStation is { } previous && station != previous)
                )
                {
                    return null;
                }
                patch = patch with { DestinationStation = station };
            }
            else if (token.Groups["day"] is { Success: true } day)
            {
                var value = day.Value.ToLowerInvariant();
                if (
                    patch.DayType is not null
                    || (patch.DayOfWeek is { } previous && previous != value)
                )
                {
                    return null;
                }
                patch = patch with { DayOfWeek = value };
            }
            else if (token.Groups["dayType"] is { Success: true } dayType)
            {
                var value = dayType.Value.ToLowerInvariant();
                if (
                    patch.DayOfWeek is not null
                    || (patch.DayType is { } previous && previous != value)
                )
                {
                    return null;
                }
                patch = patch with { DayType = value };
            }
            else if (token.Groups["bike"] is { Success: true } bikeType)
            {
                var value = bikeType.Value.ToLowerInvariant();
                if (patch.BikeType is { } previous && previous != value)
                {
                    return null;
                }
                patch = patch with { BikeType = value };
            }
            else if (token.Groups["month"].Success || token.Groups["fromDate"].Success)
            {
                if (
                    patch.DateFrom is not null
                    || patch.DateTo is not null
                    || !TryDates(token, fixture.Start.Year, out var from, out var to)
                )
                {
                    return null;
                }
                patch = patch with { DateFrom = from, DateTo = to };
            }
        }
        return new FilterCriteria(patch, allTrips, withinView);
    }

    internal DashboardFilters Apply(DashboardFilters active)
    {
        var basis = AllTrips ? new DashboardFilters() : active;
        return basis with
        {
            DateFrom = Patch.DateFrom ?? basis.DateFrom,
            DateTo = Patch.DateTo ?? basis.DateTo,
            Station = Patch.Station ?? basis.Station,
            DestinationStation = Patch.DestinationStation ?? basis.DestinationStation,
            DayOfWeek = Patch.DayOfWeek ?? (Patch.DayType is null ? basis.DayOfWeek : null),
            DayType = Patch.DayType ?? (Patch.DayOfWeek is null ? basis.DayType : null),
            BikeType = Patch.BikeType ?? basis.BikeType,
        };
    }

    private static bool TryDates(Match token, int year, out DateOnly from, out DateOnly? to)
    {
        to = null;
        var culture = CultureInfo.InvariantCulture;
        if (token.Groups["month"] is { Success: true } month)
        {
            if (
                !DateOnly.TryParseExact(
                    FormattableString.Invariant($"{year} {month.Value} 01"),
                    "yyyy MMMM dd",
                    culture,
                    DateTimeStyles.None,
                    out from
                )
            )
            {
                return false;
            }
            var days = DateTime.DaysInMonth(year, from.Month);
            if (token.Groups["firstDay"] is { Success: true } first)
            {
                var start = int.Parse(first.Value, culture);
                var end = token.Groups["lastDay"] is { Success: true } last
                    ? int.Parse(last.Value, culture)
                    : start;
                if (start < 1 || end > days || end < start)
                {
                    return false;
                }
                to = from.AddDays(end - 1);
                from = from.AddDays(start - 1);
            }
            else
            {
                to = from.AddDays(days - 1);
            }
            return true;
        }

        if (
            !DateOnly.TryParseExact(
                token.Groups["fromDate"].Value,
                "yyyy-MM-dd",
                culture,
                DateTimeStyles.None,
                out from
            )
        )
        {
            return false;
        }
        if (token.Groups["toDate"] is { Success: true } ending)
        {
            if (
                !DateOnly.TryParseExact(
                    ending.Value,
                    "yyyy-MM-dd",
                    culture,
                    DateTimeStyles.None,
                    out var end
                )
                || end < from
            )
            {
                return false;
            }
            to = end;
        }
        else if (token.Groups["dateStart"].Value.Equals("on", StringComparison.OrdinalIgnoreCase))
        {
            to = from;
        }
        return true;
    }
}
