using DashboardPort.Data;
using DashboardPort.Features.Dashboard.Query;

namespace DashboardPort.Features.Assistant.Interpret;

internal sealed record InterpretRequest
{
    public required string Message { get; init; }
    public required ChatMessage[] RecentMessages { get; init; }
    public required DashboardContext? Dashboard { get; init; }
}

internal sealed record ChatMessage
{
    public required string Role { get; init; }
    public required string Text { get; init; }
}

internal sealed record DashboardContext
{
    public required DashboardQuery Query { get; init; }
    public required string TrendMode { get; init; }
    public required uint? SelectedTripId { get; init; }
    public uint? LastOpenedTripId { get; init; }
    public DashboardFilters? PreviousCountFilters { get; init; }
    public uint[] RankedTripIds { get; init; } = [];
}
