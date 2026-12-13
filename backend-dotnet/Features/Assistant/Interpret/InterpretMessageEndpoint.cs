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

            var stream = context
                .Request.GetTypedHeaders()
                .Accept.Any(value =>
                    value.MediaType.Equals("text/event-stream", StringComparison.OrdinalIgnoreCase)
                    && value.Quality.GetValueOrDefault(1) > 0
                );
            if (stream)
            {
                if (structured is not null)
                {
                    context.Response.Headers["Assistant-Source"] = "structured_model";
                }
                return new AssistantEventStream(events =>
                    StreamAsync(events, context, input, fixture, decision, structured, cosmos)
                );
            }
            var result = await CompleteAsync(
                input,
                fixture,
                decision,
                structured,
                cosmos,
                context.RequestAborted
            );
            return result.Error is { } error
                ? Error(error.Status, error.Code, error.Message)
                : JsonResponse(context, result);
        });

    private static async Task StreamAsync(
        AssistantEventStream events,
        HttpContext context,
        InterpretRequest input,
        BikeShareFixture fixture,
        DecisionClient? decision,
        StructuredClient? structured,
        CosmosTrips? cosmos
    )
    {
        await events.SendAsync("phase", new { phase = "interpreting" });
        var preview = new ClarificationPreview(text => events.SendAsync("text", new { text }));
        Completion result;
        try
        {
            result = await CompleteAsync(
                input,
                fixture,
                decision,
                structured,
                cosmos,
                context.RequestAborted,
                structured is null ? null : preview.AppendAsync
            );
        }
        catch (TripStorageException)
        {
            result = new(
                null,
                "",
                null,
                0,
                new FoundryError(
                    503,
                    "unavailable",
                    "The service is temporarily unavailable. Try again."
                )
            );
        }
        if (result.Error is { } error)
        {
            await events.SendAsync("error", error);
            return;
        }
        if (result.Proposal?.Message is { } message && preview.Shown < message.Length)
        {
            var parts = message[preview.Shown..].Split('\n');
            for (var i = 0; i < parts.Length; i++)
            {
                await events.SendAsync("text", new { text = i == 0 ? parts[i] : "\n" + parts[i] });
            }
        }
        await events.SendAsync(
            "result",
            new
            {
                result.Proposal,
                result.Source,
                result.Usage,
                result.ModelMs,
            }
        );
    }

    private static async Task<Completion> CompleteAsync(
        InterpretRequest input,
        BikeShareFixture fixture,
        DecisionClient? decision,
        StructuredClient? structured,
        CosmosTrips? cosmos,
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

    private static IResult JsonResponse(HttpContext context, Completion result)
    {
        if (result.Usage is { } usage)
        {
            context.Response.Headers["Assistant-Input-Tokens"] = usage.InputTokens.ToString(
                CultureInfo.InvariantCulture
            );
            context.Response.Headers["Assistant-Output-Tokens"] = usage.OutputTokens.ToString(
                CultureInfo.InvariantCulture
            );
        }
        context.Response.Headers["Server-Timing"] =
            $"model;dur={result.ModelMs.ToString("F3", CultureInfo.InvariantCulture)}";
        context.Response.Headers["Assistant-Source"] = result.Source;
        return Results.Ok(result.Proposal);
    }

    private sealed record Completion(
        Interpretation? Proposal,
        string Source,
        FoundryUsage? Usage,
        double ModelMs,
        FoundryError? Error = null
    );

    private static bool ValidMessage(string value) =>
        !string.IsNullOrWhiteSpace(value) && value.EnumerateRunes().Count() <= 2000;
}
