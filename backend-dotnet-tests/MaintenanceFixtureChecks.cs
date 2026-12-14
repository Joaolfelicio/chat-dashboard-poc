using DashboardPort.Features.Maintenance;

internal static class MaintenanceFixtureChecks
{
    internal static void Run()
    {
        var fixture = MaintenanceFixture.Load(
            Path.Combine(AppContext.BaseDirectory, "fleet-maintenance-v1.json")
        );
        var north = fixture.View("person-alex", "shop-north")!;
        RequireFleet(
            north.Jobs.Count == 111 && north.Jobs.All(job => job.ShopId == "shop-north"),
            "North viewer scope."
        );
        RequireFleet(
            fixture.View("person-alex", "shop-south") is null,
            "Unauthorized shop must not resolve."
        );
        RequireFleet(
            fixture.View("person-casey", "shop-north")!.Jobs.Count == 3,
            "Apply job-level scope before projection."
        );
        RequireFleet(
            fixture.View("person-morgan", "shop-south")!.Jobs.Count == 1,
            "The broader viewer can access South."
        );

        var duplicate = new[] { north.Jobs[0], north.Jobs[0] };
        Reject(
            () => MaintenanceFixture.ValidateJobs(duplicate, fixture.Shops, fixture.People),
            "Reject duplicate jobs."
        );
        var badGraph = north.Jobs[0] with
        {
            ChecklistSteps =
            [
                north.Jobs[0].ChecklistSteps[0] with
                {
                    PrerequisiteIds = ["brake-test"],
                },
            ],
        };
        Reject(
            () => MaintenanceFixture.ValidateJobs([badGraph], fixture.Shops, fixture.People),
            "Reject prerequisite cycles."
        );
        var badPerson = north.Jobs[0] with { OwnerId = "unknown" };
        Reject(
            () => MaintenanceFixture.ValidateJobs([badPerson], fixture.Shops, fixture.People),
            "Reject unrecognized assignees."
        );
    }

    private static void Reject(Action action, string message)
    {
        try
        {
            action();
        }
        catch (InvalidDataException)
        {
            return;
        }
        throw new InvalidOperationException(message);
    }

    internal static void RequireFleet(bool condition, string message)
    {
        if (!condition)
        {
            throw new InvalidOperationException(message);
        }
    }
}
