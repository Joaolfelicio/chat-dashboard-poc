using System.Text.Json;
using DashboardPort.Features.Maintenance;
using static MaintenanceFixtureChecks;

internal static class MaintenanceStatusChecks
{
    internal static void Run()
    {
        var path = AppContext.BaseDirectory;
        var fixture = MaintenanceFixture.Load(Path.Combine(path, "fleet-maintenance-v1.json"));
        var scope = fixture.View("person-alex", "shop-north")!;
        var result = MaintenanceQueue.Read(scope, fixture.AsOf, page: 1)!;
        using var golden = JsonDocument.Parse(
            File.ReadAllText(Path.Combine(path, "fleet-maintenance-expected.json"))
        );
        var expected = golden.RootElement;
        RequireFleet(
            result.Total == expected.GetProperty("total").GetInt32(),
            "Full authorized total."
        );
        foreach (var count in expected.GetProperty("counts").EnumerateObject())
        {
            RequireFleet(
                result.Counts[count.Name] == count.Value.GetInt32(),
                $"Expected {count.Name} count."
            );
        }
        RequireFleet(
            result.Rows.Select(row => row.Id).SequenceEqual(Ids(expected, "firstPageJobIds")),
            "Stable first-page order."
        );
        RequireFleet(
            result.Priorities.Select(row => row.Id).SequenceEqual(Ids(expected, "priorityJobIds")),
            "Priority queue order."
        );
        var blocked = result.Rows.First();
        RequireFleet(
            blocked.Status == "blocked" && blocked.Overdue,
            "Blocked overdue contributes only to the blocked card."
        );
        var bike = scope.Jobs.Single(job => job.Id == "job-42");
        RequireFleet(
            MaintenanceStatus.Describe(bike, fixture.AsOf).Status == "atRisk",
            "Independent inspection can proceed."
        );
        bike = bike with
        {
            ChecklistSteps = bike
                .ChecklistSteps.Select(step =>
                    step.Id == "inspection"
                        ? step with
                        {
                            WorkState = ChecklistState.Complete,
                        }
                        : step
                )
                .ToArray(),
        };
        RequireFleet(
            MaintenanceStatus.Describe(bike, fixture.AsOf).Status == "blocked",
            "An outstanding part stops the last step."
        );
        RequireFleet(
            MaintenanceStatus.Today(
                scope.Shop,
                new DateTimeOffset(2026, 6, 19, 4, 59, 0, TimeSpan.Zero)
            ) == fixture.AsOf,
            "The due date uses the shop's local day."
        );
        RequireFleet(
            MaintenanceStatus.Today(
                scope.Shop,
                new DateTimeOffset(2026, 6, 19, 5, 0, 0, TimeSpan.Zero)
            ) == fixture.AsOf.AddDays(1),
            "The local midnight boundary advances the date."
        );
    }

    private static IEnumerable<string?> Ids(JsonElement value, string property) =>
        value.GetProperty(property).EnumerateArray().Select(item => item.GetString());
}
