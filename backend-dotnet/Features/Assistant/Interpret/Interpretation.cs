using System.Text.Json.Serialization;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret.DashboardActions;

namespace DashboardPort.Features.Assistant.Interpret;

internal sealed record Interpretation(string Outcome)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Message { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<DashboardAction>? Actions { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<uint>? RankedTripIds { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DashboardFilters? CountFilters { get; init; }

    internal object? DecisionProposal { get; init; }
    internal bool ResolveLocally { get; init; }

    internal static Interpretation Propose(IReadOnlyList<DashboardAction> actions) =>
        new("actions") { Actions = actions };

    internal static Interpretation Answer(
        string message,
        IReadOnlyList<uint>? rankedTripIds = null
    ) => new("answer") { Message = message, RankedTripIds = rankedTripIds };

    internal static Interpretation Clarify(string message) => new("clarify") { Message = message };

    internal static Interpretation Unsupported(string message) =>
        new("unsupported") { Message = message };
}
