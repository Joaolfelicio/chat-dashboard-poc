using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace DashboardPort;

internal static class Api
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        NumberHandling = JsonNumberHandling.Strict,
        RespectNullableAnnotations = true,
    };

    internal static Task<IResult> Query(HttpContext context, Dashboard dashboard)
    {
        if (context.Request.Method != "QUERY")
        {
            context.Response.Headers.Allow = "QUERY";
            context.Response.Headers.CacheControl = "no-store";
            return Task.FromResult(Error(405, "method_not_allowed", "Use QUERY on the dashboard endpoint."));
        }

        var projection = context.Request.Headers["Dashboard-Projection"];
        if (projection.Count > 0 && (projection.Count != 1 || projection[0] != "table"))
            return Task.FromResult(Invalid("Use the table dashboard projection or omit it."));

        return Read<DashboardQuery>(context.Request, query =>
        {
            if (dashboard.InvalidReason(query) is { } invalid)
                return Invalid(invalid);

            var result = dashboard.Query(query, projection.Count == 1);
            if (result is null)
                return Invalid("That page is outside the current results.");

            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(result);
        });
    }

    internal static Task<IResult> Interpret(HttpContext context, Dashboard dashboard) =>
        Read<InterpretRequest>(context.Request, input =>
        {
            if (input.RecentMessages.Any(message => message is null))
                return Invalid("The request has invalid or unsupported fields.");

            if (!ValidMessage(input.Message) || input.RecentMessages.Length > 4 ||
                input.RecentMessages.Any(m => m.Role is not ("user" or "assistant") || !ValidMessage(m.Text)))
                return Invalid("Send a message of 1–2000 characters and up to four recent messages.");

            if (input.Dashboard is { } view)
            {
                if (dashboard.InvalidReason(view.Query) is { } invalid)
                    return Invalid(invalid);
                if (view.TrendMode is not ("line" or "bar"))
                    return Invalid("The request has invalid or unsupported fields.");
                if (view.SelectedTripId == 0 || view.LastOpenedTripId == 0)
                    return Invalid("Trip ID must be positive.");
                if (view.RankedTripIds.Length > 8 || view.RankedTripIds.Contains(0U))
                    return Invalid("Ranked trips must contain up to eight positive trip IDs.");
            }

            var started = Stopwatch.GetTimestamp();
            var outcome = FilterInterpreter.Interpret(input, dashboard);
            var elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
            context.Response.Headers["Server-Timing"] =
                $"model;dur={elapsed.ToString("F3", CultureInfo.InvariantCulture)}";
            context.Response.Headers["Assistant-Source"] = "dotnet_parser";
            return Results.Ok(outcome);
        });

    private static bool ValidMessage(string value) =>
        !string.IsNullOrWhiteSpace(value) && value.EnumerateRunes().Count() <= 2000;

    private static async Task<IResult> Read<T>(HttpRequest request, Func<T, IResult> handler)
        where T : class
    {
        if (!request.HasJsonContentType())
            return Error(415, "unsupported_media_type", "Send a JSON request body.");

        JsonDocument body;
        try
        {
            body = await JsonDocument.ParseAsync(request.Body, cancellationToken: request.HttpContext.RequestAborted);
        }
        catch (BadHttpRequestException exception) when (exception.StatusCode == 413)
        {
            return Error(413, "request_too_large", "The request is too large.");
        }
        catch (JsonException)
        {
            return Error(400, "invalid_json", "The request body is not valid JSON.");
        }

        using (body)
        {
            try
            {
                if (body.Deserialize<T>(Json) is { } parsed)
                    return handler(parsed);
            }
            catch (JsonException)
            {
                // A valid JSON document may still violate the request schema.
            }
        }

        return Invalid("The request has invalid or unsupported fields.");
    }

    private static IResult Invalid(string message) => Error(422, "invalid_input", message);

    private static IResult Error(int status, string code, string message) =>
        Results.Json(new { code, message }, statusCode: status);
}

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
    public uint[] RankedTripIds { get; init; } = [];
}
