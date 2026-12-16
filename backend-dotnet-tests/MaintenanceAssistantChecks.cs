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

        RequireFleet(
            ambiguous.AssigneeQuestion is { Scope: "any", PersonIds.Length: 3 },
            "Clarification should return a structured question over authorized candidates."
        );
        var question = ambiguous.AssigneeQuestion!;
        var choice = new MaintenanceStep(
            "selectAssignee",
            null,
            null,
            default,
            default,
            null,
            null,
            null,
            2
        );
        var personSearch = new MaintenanceStep(
            "assignee",
            null,
            null,
            default,
            default,
            null,
            "Morgan",
            null,
            null,
            "Repairs"
        );
        var qualified = Apply(personSearch);
        RequireFleet(
            qualified.Query is not null
                && qualified.Query.Filters["assignee"].GetProperty("scope").GetString() == "any"
                && qualified.Query.Filters["assignee"].GetProperty("personIds").ToString()
                    == "[\"person-morgan\"]",
            "A qualified singular lookup defaults to any assignment and resolves one authorized match."
        );
        RequireFleet(
            Apply(personSearch with { Team = "South shop" })
                is { Query: null, AssigneeQuestion: null, Reason: "assignee_not_found" },
            "An unauthorized team qualifier must never fall back to the local name match."
        );
        var teamGroup = Apply(personSearch with { Operation = "assigneeGroup", Mode = "contains" });
        RequireFleet(
            teamGroup.Query is not null
                && teamGroup.Query.Filters["assignee"].GetProperty("personIds").GetArrayLength()
                    == 1,
            "Explicit groups also apply a supplied team qualifier."
        );

        var followUp = MaintenanceInterpretation.Apply(
            new([choice]),
            input with
            {
                AssigneeQuestion = question,
            },
            scope,
            fixture.AsOf
        );
        var chosen = followUp.Query!.Filters["assignee"];
        RequireFleet(
            chosen.GetProperty("scope").GetString() == "any"
                && chosen.GetProperty("personIds")[0].GetString() == "person-morgan"
                && followUp.Query.Sort is null,
            "A choice uses its original scope and does not revive a dropped sort."
        );

        foreach (
            var stale in new[]
            {
                question with
                {
                    ShopId = "wrong-shop",
                },
                question with
                {
                    PersonIds = ["person-morgan", "person-other-morgan"],
                },
                question with
                {
                    PersonIds = ["person-morgan", "person-morgan"],
                },
            }
        )
        {
            var rejected = MaintenanceInterpretation.Apply(
                new([choice]),
                input with
                {
                    AssigneeQuestion = stale,
                },
                scope,
                fixture.AsOf
            );
            RequireFleet(
                rejected.Query is null && rejected.AssigneeQuestion is null,
                "Stale or invalid choices cannot edit the view."
            );
        }
        var invalidChoice = MaintenanceInterpretation.Apply(
            new([choice with { Number = 42 }]),
            input with
            {
                AssigneeQuestion = question,
            },
            scope,
            fixture.AsOf
        );
        RequireFleet(
            invalidChoice.Query is null && invalidChoice.AssigneeQuestion == question,
            "The active question remains usable after an invalid selection."
        );

        var changedScope = MaintenanceInterpretation.Apply(
            new([choice with { Number = 3, Scope = "partsOrder" }]),
            input with
            {
                AssigneeQuestion = question,
            },
            scope,
            fixture.AsOf
        );
        RequireFleet(
            changedScope.Query!.Filters["assignee"].GetProperty("scope").GetString()
                == "partsOrder",
            "An explicit scope change revalidates the selected person in that scope."
        );
        var openFirst = new MaintenanceStep(
            "open",
            null,
            null,
            default,
            default,
            null,
            null,
            "first",
            null
        );
        var outside = MaintenanceInterpretation.Apply(
            new([openFirst], ShopRelation: "outside"),
            input,
            scope,
            fixture.AsOf
        );
        RequireFleet(
            outside
                is { Query: null, DetailJobId: null, OpenFirst: false, Reason: "shop_unavailable" },
            "A declared external shop cannot open even a valid active-shop job."
        );
        var named = Apply(openFirst with { Mode = null, Text = "Calibrate gears" });
        RequireFleet(named.DetailJobId == "job-43", "Open an exact unique authorized title.");
        var unnamedScope = Apply(
            new MaintenanceStep(
                "assignmentScopeQuestion",
                null,
                null,
                default,
                default,
                null,
                null,
                null,
                null
            )
        );
        RequireFleet(
            unnamedScope is { Query: null, Reason: "assignment_scope_unclear" },
            "An unspecified assignment type cannot silently become an owner filter."
        );

        var appliedInput = input with { Dashboard = followUp.Query };
        var reset = new MaintenanceStep(
            "resetViewFilters",
            null,
            null,
            default,
            default,
            null,
            null,
            null,
            null
        );
        var write = MaintenanceInterpretation.Apply(
            new([reset], "workRecords"),
            appliedInput,
            scope,
            fixture.AsOf
        );
        RequireFleet(
            write is { Query: null, DetailJobId: null, Reason: "work_records_read_only" },
            "A work-record request cannot apply dashboard steps even if the model includes them."
        );
        var viewReset = MaintenanceInterpretation.Apply(
            new([reset], "dashboardView"),
            appliedInput,
            scope,
            fixture.AsOf
        );
        RequireFleet(
            viewReset.Query is { Filters.Count: 0 },
            "An explicit dashboard reset remains available."
        );
        var infoWithEdit = MaintenanceInterpretation.Apply(
            new([reset], "information"),
            appliedInput,
            scope,
            fixture.AsOf
        );
        RequireFleet(
            infoWithEdit.Query is null,
            "An information request cannot edit the current view."
        );

        var providerRequest = JsonSerializer.SerializeToElement(
            MaintenanceIntentContract.Request(
                "fixture",
                appliedInput with
                {
                    AssigneeQuestion = question,
                },
                fixture.AsOf,
                scope
            )
        );
        var providerInput = providerRequest.GetProperty("input").GetString()!;
        RequireFleet(
            providerInput.Contains("Morgan Lee") && !providerInput.Contains("person-morgan"),
            "Send the candidate labels and numbered choices to the provider without stable person IDs."
        );

        var noPending = JsonSerializer.SerializeToElement(
            MaintenanceIntentContract.Request("fixture", appliedInput, fixture.AsOf, scope)
        );
        var availablePlan = noPending.GetProperty("text").GetRawText();
        RequireFleet(
            availablePlan.Contains("rescopeAssignee") && !availablePlan.Contains("selectAssignee"),
            "Only a live question offers numbered selection. An applied filter offers scope changes."
        );
        var replacing = MaintenanceIntentContract.DecodePlan(
            JsonSerializer.SerializeToElement(
                new
                {
                    shopRelation = "active",
                    plan = new
                    {
                        target = "dashboardView",
                        steps = new[]
                        {
                            new { operation = "replaceAssignee", text = "Morgan Taylor" },
                        },
                    },
                }
            )
        );
        var previouslyQualified = input with
        {
            Dashboard = qualified.Query!,
            AssigneeQuestion = question,
        };
        var replacement = MaintenanceInterpretation.Apply(
            replacing,
            previouslyQualified,
            scope,
            fixture.AsOf
        );
        RequireFleet(
            replacement.Query is not null
                && replacement.Query.Filters["assignee"].GetProperty("scope").GetString() == "any"
                && replacement.Query.Filters["assignee"].GetProperty("personIds")[0].GetString()
                    == "person-morgan-parts",
            "Replacing a committed person keeps the applied scope and accepts a person from another team."
        );
        RequireFleet(
            MaintenanceInterpretation.Apply(replacing, input, scope, fixture.AsOf)
                is { Query: null },
            "A replacement plan needs an applied filter."
        );
        var ownerOnly = MaintenanceIntentContract.DecodePlan(
            JsonSerializer.SerializeToElement(
                new
                {
                    shopRelation = "active",
                    plan = new
                    {
                        target = "dashboardView",
                        steps = new[] { new { operation = "unassigned", scope = "ownerOnly" } },
                    },
                }
            )
        );
        RequireFleet(
            ownerOnly.Steps[0].Scope == "job",
            "The model's owner-only selection maps to the existing dashboard scope."
        );

        var partsInput = input with { Dashboard = changedScope.Query! };
        var reassignedScope = MaintenanceInterpretation.Apply(
            new([choice with { Operation = "rescopeAssignee", Scope = "job", Number = null }]),
            partsInput,
            scope,
            fixture.AsOf
        );
        RequireFleet(
            reassignedScope.Query is not null
                && reassignedScope.Query.Filters["assignee"].GetProperty("scope").GetString()
                    == "job"
                && JsonElement.DeepEquals(
                    reassignedScope.Query.Filters["assignee"].GetProperty("personIds"),
                    partsInput.Dashboard.Filters["assignee"].GetProperty("personIds")
                ),
            "Changing only the assignment type preserves the committed person IDs."
        );

        var deadline = personSearch with { Operation = "deadlineState", Mode = "overdue" };
        var headline = personSearch with { Operation = "headlineStatus", Mode = "markedOverdue" };
        foreach (
            var (step, ids) in new[]
            {
                (deadline, new[] { "job-40", "job-41" }),
                (headline, new[] { "job-41" }),
            }
        )
        {
            var proposal = Apply(step);
            RequireFleet(
                proposal.Query is not null
                    && MaintenanceQueue
                        .Read(scope, fixture.AsOf, proposal.Query)!
                        .Rows.Select(row => row.Id)
                        .SequenceEqual(ids),
                "The deadline includes the blocked job while the headline matches only the marked job."
            );
        }

        var blockedJob = scope.Jobs.Single(job => job.Id == "job-40");
        var condition = MaintenanceStatus.Describe(blockedJob, fixture.AsOf);
        RequireFleet(
            condition is { Status: "blocked", Overdue: true, BlockedByParts: true }
                && condition.Summary == "Waiting on Brake assembly. The job is overdue.",
            "An overdue parts blocker has a deterministic summary."
        );
        RequireFleet(
            !MaintenanceStatus
                .Describe(scope.Jobs.Single(job => job.Id == "job-42"), fixture.AsOf)
                .BlockedByParts,
            "An unfulfilled order does not qualify while another required step can proceed."
        );

        var exampleParts = personSearch with { Operation = "partsBlockers" };
        var applyParts = new MaintenancePlan([
            exampleParts with
            {
                Operation = "applyPartsAnswer",
            },
        ]);
        var manyBlockers = scope with
        {
            Jobs = Enumerable
                .Range(1, 12)
                .Select(index => blockedJob with { Id = $"fixture-brake-{index}" })
                .ToArray(),
        };
        var answer = MaintenanceInterpretation.Apply(
            new([exampleParts], "information"),
            input,
            manyBlockers,
            fixture.AsOf
        );
        RequireFleet(
            answer is { Query: null, AnswerJobIds.Length: 5, PartsAnswer.Length: 64 }
                && answer.Message.Contains("parts orders: 12"),
            "A read-only blocker count includes all pages and exposes bounded references."
        );
        var answerContext = input with { PreviousPartsAnswer = answer.PartsAnswer };
        var appliedParts = MaintenanceInterpretation.Apply(
            applyParts,
            answerContext,
            manyBlockers,
            fixture.AsOf
        );
        RequireFleet(
            appliedParts.Query is { Page: 1, Filters.Count: 1 }
                && MaintenanceQueue.Read(manyBlockers, fixture.AsOf, appliedParts.Query)!.Total
                    == 12,
            "Applying the matching answer adds one filter and resets pagination."
        );
        var changedJobs = manyBlockers with { Jobs = manyBlockers.Jobs.Skip(1).ToArray() };
        var refreshed = MaintenanceInterpretation.Apply(
            applyParts,
            answerContext,
            changedJobs,
            fixture.AsOf
        );
        RequireFleet(
            refreshed.Query is null
                && refreshed.PartsAnswer != answer.PartsAnswer
                && refreshed.Message.Contains("parts orders: 11"),
            "A removed job refreshes the authorized answer without applying a different edit."
        );
        var movedPage = answerContext with { Dashboard = query with { Page = 1 } };
        RequireFleet(
            MaintenanceInterpretation.Apply(applyParts, movedPage, manyBlockers, fixture.AsOf)
                is { Query: null, PartsAnswer.Length: 64 },
            "A changed source view needs a new confirmation."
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

        var choicePlan = MaintenanceIntentContract.DecodePlan(
            JsonSerializer.SerializeToElement(
                new
                {
                    shopRelation = "active",
                    plan = new
                    {
                        target = "dashboardView",
                        steps = new[]
                        {
                            new
                            {
                                operation = "selectAssignee",
                                number = 2,
                                scope = (string?)null,
                            },
                        },
                    },
                }
            )
        );
        RequireFleet(
            choicePlan is { Target: "dashboardView", Steps.Length: 1 }
                && choicePlan.Steps[0].Number == 2,
            "Decode the minimal provider shape for a candidate choice."
        );
        var readOnly = MaintenanceIntentContract.DecodePlan(
            JsonSerializer.SerializeToElement(
                new { shopRelation = "active", plan = new { target = "workRecords" } }
            )
        );
        RequireFleet(
            readOnly is { Target: "workRecords", Steps.Length: 0 },
            "A provider refusal has no action slots."
        );

        try
        {
            MaintenanceIntentContract.DecodePlan(
                JsonSerializer.SerializeToElement(
                    new
                    {
                        shopRelation = "active",
                        plan = new
                        {
                            target = "dashboardView",
                            steps = new[] { new { operation = "page" } },
                        },
                    }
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
