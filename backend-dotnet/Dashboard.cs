using System.Globalization;
using System.Text.Json;

namespace DashboardPort;

internal sealed record DashboardQuery
{
    public required string TemplateId { get; init; }
    public required DashboardFilters Filters { get; init; }
    public required string Sort { get; init; }
    public required uint Page { get; init; }
}

internal sealed record DashboardFilters
{
    public DateOnly? DateFrom { get; init; }
    public DateOnly? DateTo { get; init; }
    public string? Text { get; init; }
    public string? Station { get; init; }
    public string? DestinationStation { get; init; }
    public string? DayType { get; init; }
    public string? DayOfWeek { get; init; }
    public string? BikeType { get; init; }
    public uint? MinDurationMinutes { get; init; }
}

internal sealed record Station(string Id, string Name, bool Downtown);

internal sealed record Trip(
    uint Id, DateOnly ServiceDate, string OriginStationId, string DestinationStationId,
    string BikeType, uint DurationMinutes);

internal sealed record Fixture(string DatasetId, Station[] Stations, Trip[] Trips);

internal sealed class Dashboard
{
    private const int PageSize = 8;
    private static readonly DayOfWeek[] Days =
    [
        DayOfWeek.Monday, DayOfWeek.Tuesday, DayOfWeek.Wednesday, DayOfWeek.Thursday,
        DayOfWeek.Friday, DayOfWeek.Saturday, DayOfWeek.Sunday,
    ];
    private static readonly string[] DayNames = Days.Select(day => day.ToString().ToLowerInvariant()).ToArray();
    private static readonly string[] DurationKeys = ["0-14", "15-29", "30-44", "45+"];
    private static readonly string[] DurationLabels = ["0–14 min", "15–29 min", "30–44 min", "45+ min"];
    private readonly Fixture fixture;
    private readonly Dictionary<string, Station> stations;
    private readonly DateOnly start;
    private readonly DateOnly end;

    private Dashboard(Fixture fixture)
    {
        this.fixture = fixture;
        stations = fixture.Stations.ToDictionary(station => station.Id);
        start = fixture.Trips.Min(trip => trip.ServiceDate);
        end = fixture.Trips.Max(trip => trip.ServiceDate);
    }

    internal int FixtureYear => start.Year;

    internal static Dashboard Load(string path)
    {
        using var stream = File.OpenRead(path);
        var fixture = JsonSerializer.Deserialize<Fixture>(stream, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        if (fixture is null || fixture.DatasetId != "bike-share-v1" || fixture.Trips.Length == 0)
            throw new InvalidDataException("Expected the versioned bike-share fixture.");
        return new Dashboard(fixture);
    }

    internal string? FindStation(string name) => fixture.Stations
        .FirstOrDefault(station => station.Name.Equals(name, StringComparison.OrdinalIgnoreCase) ||
            station.Id.Equals(name, StringComparison.OrdinalIgnoreCase))?.Id;

    internal string? InvalidReason(DashboardQuery query)
    {
        var filters = query.Filters;
        if (query.TemplateId != "bike-share" || query.Sort is not ("fixture" or "duration_asc" or "duration_desc") ||
            (filters.Station is { } station && station != "downtown" && !stations.ContainsKey(station)) ||
            (filters.DestinationStation is { } destination && !stations.ContainsKey(destination)) ||
            (filters.DayType is { } dayType && dayType is not ("weekday" or "weekend")) ||
            (filters.DayOfWeek is { } day && !DayNames.Contains(day)) ||
            (filters.BikeType is { } bike && bike is not ("classic" or "e-bike")))
            return "The request has invalid or unsupported fields.";

        if (query.Page == 0)
            return "Page must be at least one.";
        if (filters.Text?.Trim().EnumerateRunes().Count() > 100)
            return "Search text must contain at most 100 characters.";
        return filters.DateFrom > filters.DateTo ? "Start date must be on or before end date." : null;
    }

    internal object? Query(DashboardQuery query, bool tableOnly)
    {
        var filters = query.Filters;
        var search = filters.Text?.Trim() ?? "";
        if (search.StartsWith('#') && search.Length > 1 && search[1..].All(char.IsAsciiDigit))
            search = search[1..];

        var matching = fixture.Trips.Where(trip => Matches(trip, filters, search)).ToArray();
        var pageCount = Math.Max(1, (matching.Length + PageSize - 1) / PageSize);
        if (query.Page > pageCount)
            return null;

        IEnumerable<Trip> ordered = query.Sort switch
        {
            "duration_asc" => matching.OrderBy(trip => trip.DurationMinutes).ThenBy(trip => trip.Id),
            "duration_desc" => matching.OrderByDescending(trip => trip.DurationMinutes).ThenBy(trip => trip.Id),
            _ => matching,
        };
        var rows = ordered.Skip(((int)query.Page - 1) * PageSize).Take(PageSize)
            .Select(trip => new
            {
                trip.Id, trip.ServiceDate,
                originStation = stations[trip.OriginStationId].Name,
                destinationStation = stations[trip.DestinationStationId].Name,
                trip.BikeType, trip.DurationMinutes,
            }).ToArray();

        if (tableOnly)
            return rows;

        var byStation = matching.ToLookup(trip => trip.OriginStationId);
        var count = matching.Length;
        return new
        {
            metrics = new
            {
                matchingTrips = count,
                averageDurationMinutes = count == 0 ? (double?)null : matching.Average(trip => (double)trip.DurationMinutes),
                activeStations = byStation.Count,
                weekendShare = count == 0 ? (double?)null : (double)matching.Count(trip => IsWeekend(trip.ServiceDate.DayOfWeek)) / count,
            },
            charts = new
            {
                weekly = Weekly(filters, matching),
                station = fixture.Stations.Where(station => MatchesDeparture(station, filters.Station))
                    .Select(station => new Bucket(station.Id, station.Name, byStation[station.Id].Count()))
                    .OrderByDescending(bucket => bucket.Count).ToArray(),
                dayOfWeek = Days.Where(day => MatchesDay(day, filters)).Select(day =>
                {
                    var label = day.ToString()[..3];
                    return new Bucket(label.ToLowerInvariant(), label, matching.Count(trip => trip.ServiceDate.DayOfWeek == day));
                }).ToArray(),
                duration = DurationKeys.Select((key, index) => new Bucket(key, DurationLabels[index],
                    matching.Count(trip => Math.Min(trip.DurationMinutes / 15, 3) == index))).ToArray(),
                bikeType = new[] { "classic", "e-bike" }.Select(bike =>
                    new Bucket(bike, BikeLabel(bike), matching.Count(trip => trip.BikeType == bike))).ToArray(),
            },
            table = new { query.Page, pageSize = PageSize, pageCount, rows },
        };
    }

    private Bucket[] Weekly(DashboardFilters filters, Trip[] matching)
    {
        var from = filters.DateFrom is { } lower && lower > start ? lower : start;
        var to = filters.DateTo is { } upper && upper < end ? upper : end;
        if (from > to)
            return [];

        var firstWeek = Week(from);
        return Enumerable.Range(firstWeek, Week(to) - firstWeek + 1).Select(index =>
        {
            var date = start.AddDays(index * 7);
            var labelDate = date < from ? from : date;
            return new Bucket(date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                labelDate.ToString("MMM d", CultureInfo.InvariantCulture),
                matching.Count(trip => Week(trip.ServiceDate) == index));
        }).ToArray();
    }

    private int Week(DateOnly date) => (date.DayNumber - start.DayNumber) / 7;

    private bool Matches(Trip trip, DashboardFilters filters, string text)
    {
        var origin = stations[trip.OriginStationId];
        return (filters.DateFrom is null || trip.ServiceDate >= filters.DateFrom) &&
            (filters.DateTo is null || trip.ServiceDate <= filters.DateTo) &&
            MatchesDeparture(origin, filters.Station) &&
            (filters.DestinationStation is null || filters.DestinationStation == trip.DestinationStationId) &&
            MatchesDay(trip.ServiceDate.DayOfWeek, filters) &&
            (filters.BikeType is null || filters.BikeType == trip.BikeType) &&
            (filters.MinDurationMinutes is null || trip.DurationMinutes >= filters.MinDurationMinutes) &&
            (text.Length == 0 || origin.Name.Contains(text, StringComparison.OrdinalIgnoreCase) ||
                BikeLabel(trip.BikeType).Contains(text, StringComparison.OrdinalIgnoreCase) ||
                trip.Id.ToString(CultureInfo.InvariantCulture).Contains(text, StringComparison.Ordinal));
    }

    private static bool MatchesDeparture(Station station, string? filter) =>
        filter == "downtown" ? station.Downtown : filter is null || filter == station.Id;

    private static bool MatchesDay(DayOfWeek day, DashboardFilters filters) =>
        (filters.DayType is null || filters.DayType == (IsWeekend(day) ? "weekend" : "weekday")) &&
        (filters.DayOfWeek is null || day.ToString().Equals(filters.DayOfWeek, StringComparison.OrdinalIgnoreCase));

    private static bool IsWeekend(DayOfWeek day) => day is DayOfWeek.Saturday or DayOfWeek.Sunday;

    private static string BikeLabel(string bike) => bike == "classic" ? "Classic" : "E-bike";

    private sealed record Bucket(string Key, string Label, int Count);
}
