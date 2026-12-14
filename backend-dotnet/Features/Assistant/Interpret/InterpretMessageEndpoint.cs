using System.Globalization;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret.Decision;
using DashboardPort.Features.Assistant.Interpret.Structured;
using DashboardPort.Features.Maintenance;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Assistant.Interpret;

internal static class InterpretMessageEndpoint
{
    internal static void Map(
        WebApplication app,
        DecisionClient? decision,
        StructuredClient? structured,
        CosmosTrips? cosmos,
        MaintenanceAccess? maintenance
    )
    {
        var interpret = new InterpretMessage(decision, structured, cosmos);
        app.MapPost("/api/assistant/interpret", (HttpContext context, BikeShareFixture fixture) =>
            ReadBody(context.Request, body =>
                body.ValueKind == System.Text.Json.JsonValueKind.Object
                && body.TryGetProperty("templateId", out var template)
                && template.ValueKind == System.Text.Json.JsonValueKind.String
                && template.GetString() == MaintenanceQuery.Template
                    ? MaintenanceInterpretEndpoint.Handle(
                        context,
                        Decode<MaintenanceInterpretRequest>(body),
                        maintenance,
                        structured
                    )
                    : Handle(context, fixture, interpret, Decode<InterpretRequest>(body))
            )
        );
    }

    private static async Task<IResult> Handle(
        HttpContext context,
        BikeShareFixture fixture,
        InterpretMessage interpret,
        InterpretRequest input
    )
    {
        if (InterpretRequestValidation.InvalidReason(input, fixture) is { } invalid)
        {
            return Invalid(invalid);
        }

        if (AcceptsStream(context))
        {
            if (interpret.UsesStructuredModel)
            {
                context.Response.Headers["Assistant-Source"] = "structured_model";
            }
            return new AssistantEventStream(events =>
                StreamAsync(events, context, input, fixture, interpret)
            );
        }
        var result = await interpret.CompleteAsync(input, fixture, context.RequestAborted);
        return result.Error is { } error
            ? Error(error.Status, error.Code, error.Message)
            : JsonResponse(context, result);
    }

    internal static bool AcceptsStream(HttpContext context) =>
        context
            .Request.GetTypedHeaders()
            .Accept.Any(value =>
                value.MediaType.Equals("text/event-stream", StringComparison.OrdinalIgnoreCase)
                && value.Quality.GetValueOrDefault(1) > 0
            );

    private static async Task StreamAsync(
        AssistantEventStream events,
        HttpContext context,
        InterpretRequest input,
        BikeShareFixture fixture,
        InterpretMessage interpret
    )
    {
        await events.SendAsync("phase", new { phase = "interpreting" });
        var preview = new ClarificationPreview(text => events.SendAsync("text", new { text }));
        InterpretCompletion result;
        try
        {
            result = await interpret.CompleteAsync(
                input,
                fixture,
                context.RequestAborted,
                interpret.UsesStructuredModel ? preview.AppendAsync : null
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

    private static IResult JsonResponse(HttpContext context, InterpretCompletion result)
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
}
