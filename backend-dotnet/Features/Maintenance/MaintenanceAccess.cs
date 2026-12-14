namespace DashboardPort.Features.Maintenance;

internal sealed class MaintenanceAccess(
    MaintenanceFixture fixture,
    string viewerId,
    MaintenanceCosmos? cosmos = null
)
{
    internal async Task<MaintenanceScope?> ViewAsync(string shopId, CancellationToken cancellation)
    {
        var authorized = fixture.View(viewerId, shopId);
        if (authorized is null || cosmos is null)
        {
            return authorized;
        }
        var ids = authorized.Jobs.Select(job => job.Id).ToHashSet(StringComparer.Ordinal);
        var hosted = await cosmos.ReadAsync(shopId, fixture.JobsForShop(shopId), cancellation);
        return authorized with { Jobs = hosted.Where(job => ids.Contains(job.Id)).ToArray() };
    }

    internal MaintenanceShop[] Shops => fixture.ShopsFor(viewerId);

    internal DateOnly Today => fixture.AsOf;
}
