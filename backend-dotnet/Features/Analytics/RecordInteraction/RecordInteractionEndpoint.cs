using DashboardPort.Http;

namespace DashboardPort.Features.Analytics.RecordInteraction;

internal static class RecordInteractionEndpoint
{
    internal static void Map(WebApplication app)
    {
        app.MapPost("/api/analytics/interactions", (HttpRequest request, IAdoptionStore store) =>
            JsonRequest.Read<AdoptionEvent>(request, async input =>
            {
                if (input.Normalize() is not { } interaction)
                {
                    return JsonRequest.Invalid(
                        "Provide valid interaction metadata and distinct dashboard action kinds."
                    );
                }
                return await store.RecordAsync(
                    interaction,
                    request.HttpContext.RequestAborted
                ) switch
                {
                    RecordOutcome.Recorded => Results.NoContent(),
                    RecordOutcome.Conflict => JsonRequest.Error(
                        409,
                        "event_conflict",
                        "The interaction ID is already recorded with different metadata."
                    ),
                    _ => JsonRequest.Error(
                        503,
                        "unavailable",
                        "The service is temporarily unavailable. Try again."
                    ),
                };
            })
        );

        if (app.Services.GetRequiredService<IAdoptionStore>() is MemoryAdoption memory)
        {
            app.MapGet("/api/analytics/report", (HttpRequest request) =>
                Report(request.Query, memory)
            );
        }
    }

    private static IResult Report(IQueryCollection query, MemoryAdoption memory)
    {
        string? from = null,
            to = null;
        Guid? session = null;
        foreach (var (name, value) in query)
        {
            if (value.Count != 1 || value[0] is not { } text)
            {
                return InvalidWindow();
            }
            switch (name)
            {
                case "from" when AdoptionEvent.NormalizeTimestamp(text) is { } start:
                    from = start;
                    break;
                case "to" when AdoptionEvent.NormalizeTimestamp(text) is { } end:
                    to = end;
                    break;
                case "sessionId" when Guid.TryParse(text, out var id):
                    session = id;
                    break;
                default:
                    return InvalidWindow();
            }
        }

        if (from is not null && to is not null && string.CompareOrdinal(from, to) > 0)
        {
            return JsonRequest.Invalid("The report start must be on or before the end.");
        }
        return Results.Ok(memory.Report(from, to, session));
    }

    private static IResult InvalidWindow() =>
        JsonRequest.Invalid("Use valid report timestamps and session IDs.");
}
