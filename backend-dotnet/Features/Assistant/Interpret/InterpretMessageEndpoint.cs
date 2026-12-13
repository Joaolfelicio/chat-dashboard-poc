using System.Diagnostics;
using System.Globalization;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret.DashboardActions;
using DashboardPort.Features.Assistant.Interpret.Decision;
using DashboardPort.Features.Assistant.Interpret.ReadOnly;
using DashboardPort.Features.Assistant.Interpret.Structured;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Assistant.Interpret;

internal static class InterpretMessageEndpoint
{
    internal static void Map(
        WebApplication app,
        DecisionClient? decision,
        StructuredClient? structured,
        CosmosTrips? cosmos
    ) =>
        app.MapPost("/api/assistant/interpret", (HttpContext context, BikeShareFixture fixture) =>
            Handle(context, fixture, decision, structured, cosmos)
        );

    private static Task<IResult> Handle(
        HttpContext context,
        BikeShareFixture fixture,
        DecisionClient? decision,
        StructuredClient? structured,
        CosmosTrips? cosmos
    ) => Read<InterpretRequest>(context.Request, async input =>
        {
            if (input.RecentMessages.Any(message => message is null))
            {
                return Invalid("The request has invalid or unsupported fields.");
            }
            if (
                !ValidMessage(input.Message)
                || input.RecentMessages.Length > 4
                || input.RecentMessages.Any(m =>
                    m.Role is not ("user" or "assistant") || !ValidMessage(m.Text)
                )
            )
            {
                return Invalid(
                    "Send a message of 1–2000 characters and up to four recent messages."
                );
            }
            if (input.Dashboard is { } view)
            {
                if (view.Query.InvalidReason(fixture) is { } invalid)
                {
                    return Invalid(invalid);
                }
                if (
                    view.PreviousCountFilters is { } previous
                    && (view.Query with { Filters = previous }).InvalidReason(fixture)
                        is { } countInvalid
                )
                {
                    return Invalid(countInvalid);
                }
                if (view.TrendMode is not ("line" or "bar"))
                {
                    return Invalid("The request has invalid or unsupported fields.");
                }
                if (view.SelectedTripId == 0 || view.LastOpenedTripId == 0)
                {
                    return Invalid("Trip ID must be positive.");
                }
                if (view.RankedTripIds.Length > 8 || view.RankedTripIds.Contains(0U))
                {
                    return Invalid("Ranked trips must contain up to eight positive trip IDs.");
                }
            }

            if (cosmos is not null && input.Dashboard is not null)
            {
                fixture = await cosmos.AssistantDataAsync(context.RequestAborted);
            }
            var started = Stopwatch.GetTimestamp();
            if (structured is not null)
            {
                var result = await structured.InterpretAsync(
                    input,
                    fixture,
                    context.RequestAborted
                );
                if (result.Error is { } error)
                {
                    return Error(error.Status, error.Code, error.Message);
                }
                return Success(
                    context,
                    result.Interpretation!,
                    "structured_model",
                    result.Usage,
                    started
                );
            }
            var outcome = ReadOnlyAnswer.TryInterpret(input, fixture)
                ?? TripInterpreter.TryInterpret(input, fixture)
                ?? DashboardActionInterpreter.Interpret(input, fixture);
            var source = "dotnet_parser";
            if (
                decision is not null
                && !outcome.ResolveLocally
                && outcome.Outcome is "actions" or "answer"
            )
            {
                var result = await decision.SelectAsync(input, outcome, context.RequestAborted);
                if (result.Error is { } error)
                {
                    return Error(error.Status, error.Code, error.Message);
                }
                source = "decision";
                outcome = result.Choice switch
                {
                    "apply_proposal" => outcome,
                    "clarify" => Interpretation.Clarify(
                        "Which dashboard change and exact values should I use?"
                    ),
                    _ => Interpretation.Unsupported(
                        "I can help with supported requests about this dashboard."
                    ),
                };
                return Success(context, outcome, source, result.Usage, started);
            }
            return Success(context, outcome, source, null, started);
        });

    private static IResult Success(
        HttpContext context,
        Interpretation outcome,
        string source,
        FoundryUsage? usage,
        long started
    )
    {
        if (usage is not null)
        {
            context.Response.Headers["Assistant-Input-Tokens"] = usage.InputTokens.ToString(
                CultureInfo.InvariantCulture
            );
            context.Response.Headers["Assistant-Output-Tokens"] = usage.OutputTokens.ToString(
                CultureInfo.InvariantCulture
            );
        }
        var elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        context.Response.Headers["Server-Timing"] =
            $"model;dur={elapsed.ToString("F3", CultureInfo.InvariantCulture)}";
        context.Response.Headers["Assistant-Source"] = source;
        return Results.Ok(outcome);
    }

    private static bool ValidMessage(string value) =>
        !string.IsNullOrWhiteSpace(value) && value.EnumerateRunes().Count() <= 2000;
}
