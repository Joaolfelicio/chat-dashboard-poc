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
        try
        {
            if (MaintenanceQueue.Read(scope, access.Today, query) is not { } result)
            {
                return Invalid("That page is outside the current results.");
            }

            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(result);
        }
        catch (InvalidMaintenanceQuery error)
        {
            return Invalid(error.Message);
        }
    }
}
