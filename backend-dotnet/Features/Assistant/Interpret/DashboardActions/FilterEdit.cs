using System.Globalization;
using System.Text.RegularExpressions;
using DashboardPort.Data;

namespace DashboardPort.Features.Assistant.Interpret.DashboardActions;

internal sealed partial record FilterEdit(
    DashboardFilters Filters,
    IReadOnlyDictionary<string, object?> Patch
)
{
    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;

    [GeneratedRegex(
        @"^(?:please\s+)?(?:and(?:\s+that)?\s+)?(?:(?:just\s+)?(?:show(?:\s+me)?|filter\s+to|use)\s+)?(?:(?:all|only|just|now)\s+)*",
        Options
    )]
    private static partial Regex Introduction();

    [GeneratedRegex(@"\b(?:trips?|rides?)\b(?:\s+that)?", Options)]
    private static partial Regex Subject();

    [GeneratedRegex(
        @"^(?:and\s+)?(?:show(?:\s+me)?\s+)?(?:(?:just|only)\s+)?(?:the\s+)?"
            + @"(?:e[-\s]?bikes?|electric\s+(?:bikes?|bicycles?))(?:\s+(?:rides?|trips?))?(?:\s+only)?(?:\s+from now on)?$",
        Options
    )]
    private static partial Regex ElectricRequest();

    [GeneratedRegex(
        @"(?:^|\s+and\s+)(?:(?:trips?|rides?)\s+)?(?:search(?:\s+for)?|text(?:\s+match)?|containing|matching)\s+(?<text>.+)$",
        Options
    )]
    private static partial Regex Search();

    [GeneratedRegex(
        """^[“"‘'](?<literal>.+)[”"’'](?:\s+in\s+(?:the\s+)?(?:trip\s+)?table)?$""",
        Options
    )]
    private static partial Regex QuotedSearch();

    [GeneratedRegex(@"\s+in\s+(?:the\s+)?(?:trip\s+)?table$", Options)]
    private static partial Regex TableSuffix();

    [GeneratedRegex(
        @"(?:^|\s+)(?:(?:that\s+)?lasted\s+|with\s+a\s+duration\s+of\s+|duration\s+of\s+)?(?:at\s+least|(?:a\s+)?minimum(?:\s+duration)?(?:\s+of)?)\s+(?<minutes>[0-9]+)\s*(?:minutes?|mins?)?$",
        Options
    )]
    private static partial Regex MinimumDuration();

    [GeneratedRegex(
        @"^(?:please\s+)?(?:clear|remove|drop)\s+(?:the\s+)?(?<name>date(?:\s+range)?|text(?:\s+match)?|search|(?:departure\s+)?station|arrival\s+station|day\s+of\s+week|day\s+type|bike(?:\s+type)?|(?:minimum\s+)?duration)\s+filter$",
        Options
    )]
    private static partial Regex ClearNamed();

    [GeneratedRegex(
        @"^keep\s+everything(?:\s+else)?\s+except\s+(?<group>weekdays?|weekends?)$",
        Options
    )]
    private static partial Regex ClearDayGroup();

    internal static FilterEdit? TryParse(
        string command,
        DashboardFilters current,
        BikeShareFixture fixture
    )
    {
        if (ElectricRequest().IsMatch(command))
        {
            return Set(current, new DashboardFilters { BikeType = "e-bike" });
        }
        if (ClearNamed().Match(command) is { Success: true } clear)
        {
            return Clear(
                current,
                string.Join(
                    ' ',
                    clear
                        .Groups["name"]
                        .Value.ToLowerInvariant()
                        .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                )
            );
        }
        if (ClearDayGroup().Match(command) is { Success: true } dayGroup)
        {
            var requested = dayGroup.Groups["group"].Value.ToLowerInvariant().TrimEnd('s');
            return current.DayType == requested ? Clear(current, "day type") : null;
        }

        var body = Introduction().Replace(command, "", 1);
        string? text = null;
        if (Search().Match(body) is { Success: true } search)
        {
            var value = search.Groups["text"].Value.Trim();
            if (QuotedSearch().Match(value) is { Success: true } quoted)
            {
                text = quoted.Groups["literal"].Value.Trim();
            }
            else if (
                value.StartsWith('“')
                || value.StartsWith('"')
                || value.StartsWith('‘')
                || value.StartsWith('\'')
            )
            {
                return null;
            }
            else
            {
                text = TableSuffix().Replace(value, "").Trim();
            }
            if (text.Length == 0)
            {
                return null;
            }
            body = body[..search.Index].TrimEnd();
        }

        body = Subject().Replace(body, "").Trim();
        uint? minimum = null;
        if (MinimumDuration().Match(body) is { Success: true } duration)
        {
            if (
                !uint.TryParse(
                    duration.Groups["minutes"].Value,
                    NumberStyles.None,
                    CultureInfo.InvariantCulture,
                    out var parsed
                )
            )
            {
                return null;
            }
            minimum = parsed;
            body = body[..duration.Index].TrimEnd();
        }

        var criteria = FilterCriteria.Parse(body, fixture, null)
            ?? FilterCriteria.Parse("in " + body, fixture, null)
            ?? FilterCriteria.Parse("on " + body, fixture, null);
        if (criteria is null || criteria.AllTrips || criteria.WithinView)
        {
            return null;
        }
        var values = criteria.Patch with { Text = text, MinDurationMinutes = minimum };
        return Set(current, values);
    }

    private static FilterEdit? Set(DashboardFilters active, DashboardFilters values)
    {
        (string Key, object? Value)[] fields =
        [
            ("dateFrom", values.DateFrom),
            ("dateTo", values.DateTo),
            ("text", values.Text),
            ("station", values.Station),
            ("destinationStation", values.DestinationStation),
            ("dayType", values.DayType),
            ("dayOfWeek", values.DayOfWeek),
            ("bikeType", values.BikeType),
            ("minDurationMinutes", values.MinDurationMinutes),
        ];
        var patch = fields
            .Where(field => field.Value is not null)
            .ToDictionary(field => field.Key, field => field.Value);
        if (patch.Count == 0)
        {
            return null;
        }
        var updated = active with
        {
            DateFrom = values.DateFrom ?? active.DateFrom,
            DateTo = values.DateTo ?? active.DateTo,
            Text = values.Text ?? active.Text,
            Station = values.Station ?? active.Station,
            DestinationStation = values.DestinationStation ?? active.DestinationStation,
            DayType = values.DayType ?? active.DayType,
            DayOfWeek = values.DayOfWeek ?? active.DayOfWeek,
            BikeType = values.BikeType ?? active.BikeType,
            MinDurationMinutes = values.MinDurationMinutes ?? active.MinDurationMinutes,
        };
        if (
            (values.DayOfWeek is not null || values.DayType is not null)
            && Enum.TryParse<DayOfWeek>(updated.DayOfWeek, true, out var day)
            && !updated.MatchesDay(day)
        )
        {
            return null;
        }
        return new FilterEdit(updated, patch);
    }

    private static FilterEdit Clear(DashboardFilters active, string name)
    {
        (DashboardFilters Filters, string[] Fields) cleared = name switch
        {
            "date" or "date range" => (
                active with
                {
                    DateFrom = null,
                    DateTo = null,
                },
                ["dateFrom", "dateTo"]
            ),
            "text" or "text match" or "search" => (active with { Text = null }, ["text"]),
            "station" or "departure station" => (active with { Station = null }, ["station"]),
            "arrival station" => (
                active with
                {
                    DestinationStation = null,
                },
                ["destinationStation"]
            ),
            "day of week" => (active with { DayOfWeek = null }, ["dayOfWeek"]),
            "day type" => (active with { DayType = null }, ["dayType"]),
            "bike" or "bike type" => (active with { BikeType = null }, ["bikeType"]),
            "duration" or "minimum duration" => (
                active with
                {
                    MinDurationMinutes = null,
                },
                ["minDurationMinutes"]
            ),
            _ => throw new InvalidOperationException("Unknown filter name in a clear command."),
        };
        return new FilterEdit(
            cleared.Filters,
            cleared.Fields.ToDictionary(field => field, _ => (object?)null)
        );
    }
}
