using DashboardPort.Data;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Dashboard.Query;

internal static class QueryDashboardEndpoint
{
    internal static void Map(WebApplication app, CosmosTrips? cosmos) =>
        app.Map(
            "/api/dashboard",
            (HttpContext context, BikeShareFixture fixture, DashboardView dashboard) =>
                Handle(context, fixture, dashboard, cosmos)
        );

    private static Task<IResult> Handle(
        HttpContext context,
        BikeShareFixture fixture,
        DashboardView dashboard,
        CosmosTrips? cosmos
    )
    {
        if (context.Request.Method != "QUERY")
        {
            context.Response.Headers.Allow = "QUERY";
            context.Response.Headers.CacheControl = "no-store";
            return Task.FromResult(
                Error(405, "method_not_allowed", "Use QUERY on the dashboard endpoint.")
            );
        }

        var projection = context.Request.Headers["Dashboard-Projection"];
        if (projection.Count > 0 && (projection.Count != 1 || projection[0] != "table"))
        {
            return Task.FromResult(Invalid("Use the table dashboard projection or omit it."));
        }
        return Read<DashboardQuery>(context.Request, async query =>
        {
            if (query.InvalidReason(fixture) is { } invalid)
            {
                return Invalid(invalid);
            }
            var tableOnly = projection.Count == 1;
            object? result;
            if (cosmos is null)
            {
                result = dashboard.Read(query, tableOnly);
            }
            else
            {
                var trips = await cosmos.QueryAsync(query, tableOnly, context.RequestAborted);
                result = tableOnly
                    ? dashboard.RenderPage(query, trips)
                    : dashboard.Render(query, trips, tableOnly: false, alreadyOrdered: true);
            }
            if (result is null)
            {
                return Invalid("That page is outside the current results.");
            }
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(result);
        });
    }
}
