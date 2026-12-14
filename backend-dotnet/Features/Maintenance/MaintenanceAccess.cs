namespace DashboardPort.Features.Maintenance;

internal sealed class MaintenanceAccess(MaintenanceFixture fixture, string localViewerId)
{
    internal MaintenanceScope? View(string shopId) => fixture.View(localViewerId, shopId);

    internal DateOnly Today => fixture.AsOf;
}
