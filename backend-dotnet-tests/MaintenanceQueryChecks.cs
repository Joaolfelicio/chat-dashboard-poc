using System.Text.Json;
using DashboardPort.Features.Maintenance;
using static MaintenanceFixtureChecks;

internal static class MaintenanceQueryChecks
{
    internal static void Run()
    {
        var fixture = MaintenanceFixture.Load(
            Path.Combine(AppContext.BaseDirectory, "fleet-maintenance-v1.json")
        );
        var scope = fixture.View("person-alex", "shop-north")!;
        var query = new MaintenanceQuery
        {
            TemplateId = MaintenanceQuery.Template,
            ShopId = scope.Shop.Id,
            Filters = [],
            Page = 1,
        };
        foreach (var field in MaintenanceFields.Definitions)
        {
            foreach (var direction in new[] { "ascending", "descending" })
            {
                var sorted = query with { Sort = new(field.Id, direction) };
                var allRows = Enumerable
                    .Range(1, 12)
                    .SelectMany(page =>
                        MaintenanceQueue
                            .Read(scope, fixture.AsOf, sorted with { Page = page })!
                            .Rows
                    )
                    .ToArray();
                RequireFleet(
                    allRows.Length == 111
                        && allRows.Select(row => row.Id).Distinct().Count() == 111,
                    $"{field.Id} {direction} does not skip rows."
                );
                RequireFleet(
                    allRows
                        .Select(row => row.Id)
                        .SequenceEqual(
                            Enumerable
                                .Range(1, 12)
                                .SelectMany(page =>
                                    MaintenanceQueue
                                        .Read(scope, fixture.AsOf, sorted with { Page = page })!
                                        .Rows
                                )
                                .Select(row => row.Id)
                        ),
                    $"{field.Id} {direction} must remain stable across reads."
                );
                if (field.Id == "dueDate")
                {
                    RequireFleet(
                        allRows[^1].DueDate is null,
                        "Missing dates sort after known dates in both directions."
                    );
                }
            }

            object value = field.Kind switch
            {
                "date" => "2026-06-18",
                "number" => 1,
                "choice" => field.Values![0],
                _ => "brake",
            };
            foreach (
                var operation in new[]
                {
                    "equals",
                    "contains",
                    "atLeast",
                    "atMost",
                    "between",
                    "missing",
                }
            )
            {
                Dictionary<string, object> payload = new() { ["operator"] = operation };
                if (operation != "missing")
                {
                    payload["value"] = value;
                }
                if (operation == "between")
                {
                    payload["upper"] = value;
                }
                var proposed = query with
                {
                    Filters = new() { [field.Id] = JsonSerializer.SerializeToElement(payload) },
                };
                var allowed =
                    operation is "equals" or "missing"
                    || (operation == "contains" && field.Kind == "text")
                    || (
                        (operation is "atLeast" or "atMost" or "between")
                        && (field.Kind is "date" or "number")
                    );
                try
                {
                    var result = MaintenanceQueue.Read(scope, fixture.AsOf, proposed);
                    RequireFleet(
                        allowed && result?.Page == 1,
                        $"{field.Id} must reject {operation}."
                    );
                }
                catch (InvalidMaintenanceQuery)
                {
                    RequireFleet(!allowed, $"{field.Id} must allow {operation}.");
                }
            }
        }

        var job = scope.Jobs.First(job => job.Id == "job-42");
        var mixed = job with
        {
            PartsOrders =
            [
                job.PartsOrders[0],
                job.PartsOrders[0] with
                {
                    Id = "already-fulfilled",
                    AssigneeId = "person-casey",
                    OrderState = PartsOrderState.Fulfilled,
                },
            ],
        };
        var combined = query with
        {
            Filters = new()
            {
                ["assignee"] = JsonSerializer.SerializeToElement(
                    new { scope = "partsOrder", personIds = new[] { "person-casey" } }
                ),
                ["partsOrder.state"] = JsonSerializer.SerializeToElement(
                    new { @operator = "equals", value = "inProgress" }
                ),
            },
        };
        var isolated = scope with { Jobs = [mixed] };
        RequireFleet(
            MaintenanceQueue.Read(isolated, fixture.AsOf, combined)?.Total == 0,
            "Child assignment and state must match the same order."
        );
    }
}
