using System.Globalization;

namespace DashboardPort.Data;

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

    internal IEnumerable<Trip> MatchingTrips(BikeShareFixture fixture)
    {
        var search = SearchTerm();
        return fixture.Trips.Where(trip =>
            Matches(trip, fixture.StationsById[trip.OriginStationId], search)
        );
    }

    internal string SearchTerm()
    {
        var search = Text?.Trim() ?? "";
        if (search.StartsWith('#') && search.Length > 1 && search[1..].All(char.IsAsciiDigit))
        {
            search = search[1..];
        }
        return search;
    }

    private bool Matches(Trip trip, Station origin, string text)
    {
        return (DateFrom is null || trip.ServiceDate >= DateFrom)
            && (DateTo is null || trip.ServiceDate <= DateTo)
            && MatchesDeparture(origin)
            && (DestinationStation is null || DestinationStation == trip.DestinationStationId)
            && MatchesDay(trip.ServiceDate.DayOfWeek)
            && (BikeType is null || BikeType == trip.BikeType)
            && (MinDurationMinutes is null || trip.DurationMinutes >= MinDurationMinutes)
            && (
                text.Length == 0
                || origin.Name.Contains(text, StringComparison.OrdinalIgnoreCase)
                || trip.BikeType.Contains(text, StringComparison.OrdinalIgnoreCase)
                || trip.Id.ToString(CultureInfo.InvariantCulture)
                    .Contains(text, StringComparison.Ordinal)
            );
    }

    internal bool MatchesDeparture(Station station) =>
        Station == "downtown" ? station.Downtown : Station is null || Station == station.Id;

    internal bool MatchesDay(DayOfWeek day) =>
        (DayType is null || DayType == (IsWeekend(day) ? "weekend" : "weekday"))
        && (
            DayOfWeek is null
            || day.ToString().Equals(DayOfWeek, StringComparison.OrdinalIgnoreCase)
        );

    internal static bool IsWeekend(DayOfWeek day) =>
        day is System.DayOfWeek.Saturday or System.DayOfWeek.Sunday;
}
