using DashboardPort.Data;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Dashboard.Query;

internal static class QueryDashboardEndpoint
{
    internal static void Map(WebApplication app) => app.Map("/api/dashboard", Handle);

    private static Task<IResult> Handle(HttpContext context, BikeShareFixture fixture, DashboardView dashboard)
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
            if (query.InvalidReason(fixture) is { } invalid)
                return Invalid(invalid);

            var result = dashboard.Read(query, projection.Count == 1);
            if (result is null)
                return Invalid("That page is outside the current results.");

            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(result);
        });
    }
}
