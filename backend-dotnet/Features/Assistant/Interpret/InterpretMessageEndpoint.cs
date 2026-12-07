using System.Diagnostics;
using System.Globalization;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret.DashboardActions;
using DashboardPort.Features.Assistant.Interpret.ReadOnly;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Assistant.Interpret;

internal static class InterpretMessageEndpoint
{
    internal static void Map(WebApplication app) => app.MapPost("/api/assistant/interpret", Handle);

    private static Task<IResult> Handle(HttpContext context, BikeShareFixture fixture) =>
        Read<InterpretRequest>(context.Request, input =>
        {
            if (input.RecentMessages.Any(message => message is null))
                return Invalid("The request has invalid or unsupported fields.");

            if (!ValidMessage(input.Message) || input.RecentMessages.Length > 4 ||
                input.RecentMessages.Any(m => m.Role is not ("user" or "assistant") || !ValidMessage(m.Text)))
                return Invalid("Send a message of 1–2000 characters and up to four recent messages.");

            if (input.Dashboard is { } view)
            {
                if (view.Query.InvalidReason(fixture) is { } invalid)
                    return Invalid(invalid);
                if (view.TrendMode is not ("line" or "bar"))
                    return Invalid("The request has invalid or unsupported fields.");
                if (view.SelectedTripId == 0 || view.LastOpenedTripId == 0)
                    return Invalid("Trip ID must be positive.");
                if (view.RankedTripIds.Length > 8 || view.RankedTripIds.Contains(0U))
                    return Invalid("Ranked trips must contain up to eight positive trip IDs.");
            }

            var started = Stopwatch.GetTimestamp();
            var outcome = ReadOnlyAnswer.TryInterpret(input, fixture)
                ?? TripInterpreter.TryInterpret(input, fixture)
                ?? DashboardActionInterpreter.Interpret(input, fixture);
            var elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
            context.Response.Headers["Server-Timing"] =
                $"model;dur={elapsed.ToString("F3", CultureInfo.InvariantCulture)}";
            context.Response.Headers["Assistant-Source"] = "dotnet_parser";
            return Results.Ok(outcome);
        });

    private static bool ValidMessage(string value) =>
        !string.IsNullOrWhiteSpace(value) && value.EnumerateRunes().Count() <= 2000;
}
