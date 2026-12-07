using DashboardPort.Data;

namespace DashboardPort.Features.Dashboard.Query;

internal sealed record DashboardQuery
{
    public required string TemplateId { get; init; }
    public required DashboardFilters Filters { get; init; }
    public required string Sort { get; init; }
    public required uint Page { get; init; }

    private static readonly string[] DayNames = Enum.GetNames<DayOfWeek>()
        .Select(day => day.ToLowerInvariant()).ToArray();

    internal string? InvalidReason(BikeShareFixture fixture)
    {
        var filters = Filters;
        if (TemplateId != "bike-share" || Sort is not ("fixture" or "duration_asc" or "duration_desc") ||
            (filters.Station is { } station && station != "downtown" && !fixture.StationsById.ContainsKey(station)) ||
            (filters.DestinationStation is { } destination && !fixture.StationsById.ContainsKey(destination)) ||
            (filters.DayType is { } dayType && dayType is not ("weekday" or "weekend")) ||
            (filters.DayOfWeek is { } day && !DayNames.Contains(day)) ||
            (filters.BikeType is { } bike && bike is not ("classic" or "e-bike")))
            return "The request has invalid or unsupported fields.";

        if (Page == 0)
            return "Page must be at least one.";
        if (filters.Text?.Trim().EnumerateRunes().Count() > 100)
            return "Search text must contain at most 100 characters.";
        return filters.DateFrom > filters.DateTo ? "Start date must be on or before end date." : null;
    }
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
