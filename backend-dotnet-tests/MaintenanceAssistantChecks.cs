using System.Text.Json;
using DashboardPort.Features.Maintenance;
using static MaintenanceFixtureChecks;

internal static class MaintenanceAssistantChecks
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
            Page = 2,
        };
        var input = new MaintenanceInterpretRequest(MaintenanceQuery.Template, "fixture", query);

        MaintenanceProposal Apply(params MaintenanceStep[] steps) =>
            MaintenanceInterpretation.Apply(new MaintenancePlan(steps), input, scope, fixture.AsOf);

        var ambiguous = Apply(
            new MaintenanceStep(
                "sort",
                "dueDate",
                null,
                default,
                default,
                null,
                null,
                "descending",
                null
            ),
            new MaintenanceStep(
                "assignee",
                null,
                null,
                default,
                default,
                "any",
                "Morgan",
                "person",
                null
            )
        );
        RequireFleet(
            ambiguous.Query is null
                && ambiguous.Message.Contains("Morgan Lee")
                && ambiguous.Message.Contains("Morgan Taylor"),
            "Ambiguous assignment cannot partially apply a sort."
        );

        var edited = Apply(
            new MaintenanceStep(
                "assignee",
                null,
                null,
                default,
                default,
                "any",
                "Morgan Lee",
                "person",
                null
            ),
            new MaintenanceStep(
                "sort",
                "dueDate",
                null,
                default,
                default,
                null,
                null,
                "descending",
                null
            ),
            new MaintenanceStep("open", null, null, default, default, null, null, "first", null)
        );
        RequireFleet(
            edited is { Query.Page: 1, OpenFirst: true, DetailJobId: null },
            "Compound edit resets its page and defers first-job selection."
        );
        var matched = MaintenanceQueue.Read(scope, fixture.AsOf, edited.Query!)!;
        RequireFleet(
            matched.Total == 100 && matched.Rows.First().Id == "job-100",
            "The edit finds approved work before page slicing."
        );

        var priorities = Apply(
            new MaintenanceStep(
                "priorities",
                null,
                null,
                default,
                default,
                "current",
                null,
                null,
                null
            )
        );
        RequireFleet(
            priorities.Query is null
                && priorities.AnswerJobIds!.SequenceEqual(["job-42", "job-43"]),
            "Ranking answers preserve dashboard state and expose ordered references."
        );
        var reference = MaintenanceInterpretation.Apply(
            new MaintenancePlan([
                new MaintenanceStep(
                    "open",
                    null,
                    null,
                    default,
                    default,
                    null,
                    null,
                    "previous",
                    2
                ),
            ]),
            input with
            {
                PreviousJobIds = priorities.AnswerJobIds,
            },
            scope,
            fixture.AsOf
        );
        RequireFleet(
            reference is { Query: null, DetailJobId: "job-43" },
            "Open a past ranked result without edits."
        );
        var denied = Apply(
            new MaintenanceStep("open", null, null, default, default, null, "job-300", null, null)
        );
        RequireFleet(
            denied.DetailJobId is null,
            "A job outside the active scope cannot be selected."
        );
        var page = Apply(
            new MaintenanceStep("page", null, null, default, default, null, null, "next", null)
        );
        RequireFleet(page.Query?.Page == 3, "A relative page move uses the active page.");

        try
        {
            MaintenanceIntentContract.DecodePlan(
                JsonSerializer.SerializeToElement(
                    new { steps = new[] { new { operation = "page" } } }
                )
            );
            throw new InvalidOperationException("Missing provider fields must fail validation.");
        }
        catch (JsonException)
        {
            // The provider must send the complete schema, even for nullable fields.
        }
    }
}
