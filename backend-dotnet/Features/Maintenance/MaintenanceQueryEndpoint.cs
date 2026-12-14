using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Maintenance;

internal static class MaintenanceQueryEndpoint
{
    internal static IResult Read(
        HttpContext context,
        MaintenanceQuery query,
        MaintenanceAccess? access
    )
    {
        if (access is null || access.View(query.ShopId) is not { } scope)
        {
            return Error(404, "not_found", "This shop is unavailable.");
        }
        if (query.Filters.Count > 0)
        {
            return Invalid("This Fleet view does not accept filters yet.");
        }
        if (MaintenanceQueue.Read(scope, access.Today, query.Page) is not { } result)
        {
            return Invalid("That page is outside the current results.");
        }

        context.Response.Headers.CacheControl = "no-store";
        return Results.Ok(result);
    }
}
