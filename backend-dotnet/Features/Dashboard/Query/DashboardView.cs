using System.Globalization;
using DashboardPort.Data;

namespace DashboardPort.Features.Dashboard.Query;

internal sealed class DashboardView(BikeShareFixture fixture)
{
    internal const int PageSize = 8;
    private static readonly DayOfWeek[] Days =
    [
        DayOfWeek.Monday,
        DayOfWeek.Tuesday,
        DayOfWeek.Wednesday,
        DayOfWeek.Thursday,
        DayOfWeek.Friday,
        DayOfWeek.Saturday,
        DayOfWeek.Sunday,
    ];
    private static readonly string[] DurationKeys = ["0-14", "15-29", "30-44", "45+"];
    private static readonly string[] DurationLabels =
    [
        "0–14 min",
        "15–29 min",
        "30–44 min",
        "45+ min",
    ];

    internal object? Read(DashboardQuery query, bool tableOnly) =>
        Render(query, query.Filters.MatchingTrips(fixture).ToArray(), tableOnly);

    internal object? Render(
        DashboardQuery query,
        Trip[] matching,
        bool tableOnly,
        bool alreadyOrdered = false
    )
    {
        var filters = query.Filters;
        var pageCount = Math.Max(1, (matching.Length + PageSize - 1) / PageSize);
        if (query.Page > pageCount)
        {
            return null;
        }
        IEnumerable<Trip> ordered = (alreadyOrdered ? "fixture" : query.Sort) switch
        {
            "duration_asc" => matching
                .OrderBy(trip => trip.DurationMinutes)
                .ThenBy(trip => trip.Id),
            "duration_desc" => matching
                .OrderByDescending(trip => trip.DurationMinutes)
                .ThenBy(trip => trip.Id),
            _ => matching,
        };
        var rows = ordered
            .Skip(((int)query.Page - 1) * PageSize)
            .Take(PageSize)
            .Select(fixture.ToRow)
            .ToArray();

        if (tableOnly)
        {
            return rows;
        }
        var byStation = matching.ToLookup(trip => trip.OriginStationId);
        var count = matching.Length;
        return new
        {
            metrics = new
            {
                matchingTrips = count,
                averageDurationMinutes = count == 0
                    ? (double?)null
                    : matching.Average(trip => (double)trip.DurationMinutes),
                activeStations = byStation.Count,
                weekendShare = count == 0
                    ? (double?)null
                    : (double)
                        matching.Count(trip =>
                            DashboardFilters.IsWeekend(trip.ServiceDate.DayOfWeek)
                        ) / count,
            },
            charts = new
            {
                weekly = Weekly(filters, matching),
                station = fixture
                    .Stations.Where(station => filters.MatchesDeparture(station))
                    .Select(station => new Bucket(
                        station.Id,
                        station.Name,
                        byStation[station.Id].Count()
                    ))
                    .OrderByDescending(bucket => bucket.Count)
                    .ToArray(),
                dayOfWeek = Days.Where(day => filters.MatchesDay(day))
                    .Select(day =>
                    {
                        var label = day.ToString()[..3];
                        return new Bucket(
                            label.ToLowerInvariant(),
                            label,
                            matching.Count(trip => trip.ServiceDate.DayOfWeek == day)
                        );
                    })
                    .ToArray(),
                duration = DurationKeys
                    .Select(
                        (key, index) =>
                            new Bucket(
                                key,
                                DurationLabels[index],
                                matching.Count(trip =>
                                    Math.Min(trip.DurationMinutes / 15, 3) == index
                                )
                            )
                    )
                    .ToArray(),
                bikeType = new[] { "classic", "e-bike" }
                    .Select(bike => new Bucket(
                        bike,
                        BikeLabel(bike),
                        matching.Count(trip => trip.BikeType == bike)
                    ))
                    .ToArray(),
            },
            table = new
            {
                query.Page,
                pageSize = PageSize,
                pageCount,
                rows,
            },
        };
    }

    internal TripRow[]? RenderPage(DashboardQuery query, Trip[] trips) =>
        query.Page > 1 && trips.Length == 0 ? null : trips.Select(fixture.ToRow).ToArray();

    private Bucket[] Weekly(DashboardFilters filters, Trip[] matching)
    {
        var from = filters.DateFrom is { } lower && lower > fixture.Start ? lower : fixture.Start;
        var to = filters.DateTo is { } upper && upper < fixture.End ? upper : fixture.End;
        if (from > to)
        {
            return [];
        }
        var firstWeek = Week(from);
        return Enumerable
            .Range(firstWeek, Week(to) - firstWeek + 1)
            .Select(index =>
            {
                var date = fixture.Start.AddDays(index * 7);
                var labelDate = date < from ? from : date;
                return new Bucket(
                    date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    labelDate.ToString("MMM d", CultureInfo.InvariantCulture),
                    matching.Count(trip => Week(trip.ServiceDate) == index)
                );
            })
            .ToArray();
    }

    private int Week(DateOnly date) => (date.DayNumber - fixture.Start.DayNumber) / 7;

    private static string BikeLabel(string bike) => bike == "classic" ? "Classic" : "E-bike";

    private sealed record Bucket(string Key, string Label, int Count);
}
