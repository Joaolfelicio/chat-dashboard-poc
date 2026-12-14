using System.Text.Json;
using DashboardPort.Data;
using DashboardPort.Features.Maintenance;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Dashboard.Query;

internal static class QueryDashboardEndpoint
{
    internal static void Map(
        WebApplication app,
        CosmosTrips? cosmos,
        MaintenanceAccess? maintenance
    ) =>
        app.Map(
            "/api/dashboard",
            (HttpContext context, BikeShareFixture fixture, DashboardView dashboard) =>
                Handle(context, fixture, dashboard, cosmos, maintenance)
        );

    private static Task<IResult> Handle(
        HttpContext context,
        BikeShareFixture fixture,
        DashboardView dashboard,
        CosmosTrips? cosmos,
        MaintenanceAccess? maintenance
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
        return ReadBody(context.Request, async body =>
        {
            if (
                body.ValueKind == JsonValueKind.Object
                && body.TryGetProperty("templateId", out var template)
                && template.ValueKind == JsonValueKind.String
                && template.GetString() == MaintenanceQuery.Template
            )
            {
                if (projection.Count != 0)
                {
                    return Invalid("Omit the dashboard projection for Fleet maintenance.");
                }
                return await MaintenanceQueryEndpoint.Read(
                    context,
                    Decode<MaintenanceQuery>(body),
                    maintenance
                );
            }
            var query = Decode<DashboardQuery>(body);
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
