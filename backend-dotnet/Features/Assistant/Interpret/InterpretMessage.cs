using System.Diagnostics;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret.DashboardActions;
using DashboardPort.Features.Assistant.Interpret.Decision;
using DashboardPort.Features.Assistant.Interpret.ReadOnly;
using DashboardPort.Features.Assistant.Interpret.Structured;

namespace DashboardPort.Features.Assistant.Interpret;

internal sealed class InterpretMessage(
    DecisionClient? decision,
    StructuredClient? structured,
    CosmosTrips? cosmos
)
{
    internal bool UsesStructuredModel => structured is not null;

    internal async Task<InterpretCompletion> CompleteAsync(
        InterpretRequest input,
        BikeShareFixture fixture,
        CancellationToken cancellation,
        Func<string, Task>? onText = null
    )
    {
        if (cosmos is not null && input.Dashboard is not null)
        {
            fixture = await cosmos.AssistantDataAsync(cancellation);
        }
        var started = Stopwatch.GetTimestamp();
        double Elapsed() => Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        if (structured is not null)
        {
            var result = await structured.InterpretAsync(input, fixture, cancellation, onText);
            return new(
                result.Interpretation,
                "structured_model",
                result.Usage,
                Elapsed(),
                result.Error
            );
        }
        var outcome = ReadOnlyAnswer.TryInterpret(input, fixture)
            ?? TripInterpreter.TryInterpret(input, fixture)
            ?? DashboardActionInterpreter.Interpret(input, fixture);
        if (
            decision is null
            || outcome.ResolveLocally
            || outcome.Outcome is not ("actions" or "answer")
        )
        {
            return new(outcome, "dotnet_parser", null, Elapsed());
        }

        var selected = await decision.SelectAsync(input, outcome, cancellation);
        outcome = selected.Choice switch
        {
            "apply_proposal" => outcome,
            "clarify" => Interpretation.Clarify(
                "Which dashboard change and exact values should I use?"
            ),
            _ => Interpretation.Unsupported(
                "I can help with supported requests about this dashboard."
            ),
        };
        return new(outcome, "decision", selected.Usage, Elapsed(), selected.Error);
    }
}

internal sealed record InterpretCompletion(
    Interpretation? Proposal,
    string Source,
    FoundryUsage? Usage,
    double ModelMs,
    FoundryError? Error = null
);
