using DashboardPort.Features.Maintenance;
using static MaintenanceFixtureChecks;

internal static class MaintenanceAssigneeChecks
{
    internal static void Run()
    {
        var fixture = MaintenanceFixture.Load(
            Path.Combine(AppContext.BaseDirectory, "fleet-maintenance-v1.json")
        );
        var north = fixture.View("person-alex", "shop-north")!;
        var candidates = MaintenanceAssignees.Candidates(north, "any");
        Test("  morgan lee  ", "person", ["person-morgan"]);
        Test("Morgan", "person", ["person-casey", "person-morgan", "person-morgan-parts"]);
        Test("Morgan", "startsWith", ["person-morgan", "person-morgan-parts"]);
        Test("Morgan", "contains", ["person-casey", "person-morgan", "person-morgan-parts"]);
        Test("leet", "person", []);

        var extra = new MaintenancePerson("new-morgan", "Morgan Lee", "Internal");
        RequireFleet(
            MaintenanceAssignees
                .Find([.. candidates, extra], "Morgan Lee", "person")
                .Select(person => person.Id)
                .SequenceEqual(["person-morgan", "new-morgan"]),
            "Shared exact names must remain distinct."
        );
        var acrossPages = Enumerable
            .Range(1, 25)
            .Select(index => new MaintenancePerson($"group-{index}", $"Morgan {index}", null))
            .ToArray();
        RequireFleet(
            MaintenanceAssignees.Find(acrossPages, "Morgan", "startsWith").Length == 25,
            "Group matching is independent of the picker page size."
        );
        var limited = fixture.View("person-casey", "shop-north")!;
        var visible = MaintenanceAssignees.Candidates(limited, "any");
        RequireFleet(
            visible.All(person => person.Id != "person-morgan"),
            "People assigned only outside the visible job set must not appear."
        );
        RequireFleet(
            MaintenanceAssignees
                .Candidates(north, "partsOrder")
                .Select(person => person.Id)
                .Order(StringComparer.Ordinal)
                .SequenceEqual(["person-alex", "person-morgan-parts"]),
            "Assignment scope limits candidates."
        );

        void Test(string text, string mode, string[] expected) =>
            RequireFleet(
                MaintenanceAssignees
                    .Find(candidates, text, mode)
                    .Select(person => person.Id)
                    .SequenceEqual(expected),
                $"Match {text} ({mode})."
            );
    }
}
