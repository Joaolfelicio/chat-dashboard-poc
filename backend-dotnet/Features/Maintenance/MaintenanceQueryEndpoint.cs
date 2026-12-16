using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Maintenance;

internal static class MaintenanceQueryEndpoint
{
    internal static async Task<IResult> Read(
        HttpContext context,
        MaintenanceQuery query,
        MaintenanceAccess? access
    )
    {
        if (
            access is null
            || await access.ViewAsync(query.ShopId, context.RequestAborted) is not { } scope
        )
        {
            return Error(404, "not_found", "This shop is unavailable.");
        }
        try
        {
            if (MaintenanceQueue.Read(scope, access.Today, query) is not { } result)
            {
                return Error(400, "page_out_of_range", "That page is outside the current results.");
            }

            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(result with { AvailableShops = access.Shops });
        }
        catch (InvalidMaintenanceQuery error)
        {
            return Invalid(error.Message);
        }
    }
}
