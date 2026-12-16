using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceProposal(
    string Message,
    MaintenanceQuery? Query = null,
    string? DetailJobId = null,
    string[]? AnswerJobIds = null,
    bool OpenFirst = false,
    MaintenanceAssigneeQuestion? AssigneeQuestion = null,
    string? Reason = null,
    string? PartsAnswer = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        MaintenancePlanTrace? EvaluationPlan = null
);

internal sealed record MaintenancePlanTrace(string Target, string[] Operations);

internal static class MaintenanceInterpretation
{
    internal static MaintenanceProposal Apply(
        MaintenancePlan plan,
        MaintenanceInterpretRequest input,
        MaintenanceScope scope,
        DateOnly today
    )
    {
        if (
            plan.ShopRelation == "outside"
            || plan.Steps?.Any(step => step?.Operation == "shopBoundary") == true
        )
        {
            return new(
                $"Fleet can only show work from the active shop ({scope.Shop.DisplayName}). The view is unchanged.",
                Reason: "shop_unavailable"
            );
        }
        if (plan.ShopRelation != "active")
        {
            return new(
                $"Which shop did you mean? This chat is showing {scope.Shop.DisplayName}.",
                Reason: "shop_unclear"
            );
        }
        if (plan.Target == "workRecords")
        {
            return new(
                "Fleet can show work, but it cannot change work records.",
                Reason: "work_records_read_only"
            );
        }
        if (plan.Target is not ("dashboardView" or "information" or "clarification"))
        {
            return new("Which Fleet change would you like?");
        }
        if (plan.Steps is not { Length: > 0 and <= 12 } || plan.Steps.Any(step => step is null))
        {
            return new("Which Fleet change would you like?");
        }

        if (
            plan.Target != "dashboardView"
            && plan.Steps.Any(step =>
                plan.Target == "information"
                    ? step.Operation is not ("priorities" or "blockers" or "partsBlockers")
                    : step.Operation
                        is not ("clarify" or "sortUnavailable" or "assignmentScopeQuestion")
            )
        )
        {
            return new("Which Fleet change would you like?");
        }

        if (plan.Steps.Any(step => step.Operation is "partsBlockers" or "applyPartsAnswer"))
        {
            return plan.Steps.Length == 1
                ? PartsBlockers(input, scope, today, plan.Steps[0].Operation == "applyPartsAnswer")
                : new("Ask about blocked jobs or apply the previous answer in a separate turn.");
        }

        var current = input.Dashboard;
        var filters = new Dictionary<string, JsonElement>(current.Filters, StringComparer.Ordinal);
        var next = current with { Filters = filters };
        MaintenanceStep? open = null;
        MaintenanceStep? answer = null;
        int? page = null;

        try
        {
            foreach (var step in plan.Steps)
            {
                switch (step.Operation)
                {
                    case "clarify":
                        return new(
                            step.Text is { Length: > 0 and <= 240 }
                                ? step.Text
                                : "Which Fleet change would you like?",
                            AssigneeQuestion: input.AssigneeQuestion?.Resolve(scope) is not null
                                ? input.AssigneeQuestion
                                : null
                        );
                    case "sortUnavailable":
                        return new(
                            "That sort field isn't available in Fleet. The current order is unchanged.",
                            Reason: "sort_unavailable"
                        );
                    case "assignmentScopeQuestion":
                        return new(
                            "Do you mean jobs without an owner, or unassigned checklist or parts work?",
                            Reason: "assignment_scope_unclear"
                        );
                    case "unassigned" when step.Scope is "job" or "checklist" or "partsOrder":
                        if (step.Scope != "job")
                        {
                            return new(
                                "Fleet can filter for jobs without an owner. Unassigned child work isn't a view filter.",
                                Reason: "filter_unavailable"
                            );
                        }
                        filters["owner"] = JsonSerializer.SerializeToElement(
                            new { @operator = "missing" }
                        );
                        break;
                    case "deadlineState" when step.Mode is "overdue" or "notOverdue":
                        filters["deadlineState"] = Filter("equals", step.Mode);
                        break;
                    case "headlineStatus" when step.Mode is not null:
                        filters["status"] = Filter(
                            "equals",
                            step.Mode == "markedOverdue" ? "overdue" : step.Mode
                        );
                        break;
                    case "jobTitle" when step.Mode is "equals" or "contains":
                        filters["title"] = Filter(step.Mode, Need(step.Text));
                        break;
                    case "filter"
                        when step.Field is not ("owner" or "deadlineState" or "status" or "title"):
                        filters[Need(step.Field)] = Filter(step);
                        break;
                    case "clearFilter":
                        filters.Remove(Need(step.Field));
                        break;
                    case "resetViewFilters":
                        filters.Clear();
                        break;
                    case "selectAssignee":
                        if (input.AssigneeQuestion?.Resolve(scope) is not { } candidates)
                        {
                            return new(
                                "That assignee choice is no longer available. Please search again."
                            );
                        }
                        if (step.Number is not > 0 || step.Number > candidates.Length)
                        {
                            return new(
                                "Which assignee from the list did you mean?",
                                AssigneeQuestion: input.AssigneeQuestion
                            );
                        }
                        var person = candidates[step.Number.Value - 1];
                        var chosenScope = step.Scope ?? input.AssigneeQuestion.Scope;
                        if (
                            !MaintenanceAssignees.ValidScope(chosenScope)
                            || !MaintenanceAssignees
                                .Candidates(scope, chosenScope)
                                .Any(candidate => candidate.Id == person.Id)
                        )
                        {
                            return new(
                                "That person isn't available in the requested assignment scope.",
                                Reason: "assignee_not_found"
                            );
                        }
                        filters["assignee"] = AssigneeFilter(chosenScope, [person]);
                        break;
                    case "rescopeAssignee":
                        if (
                            step.Scope is not { } newScope
                            || !MaintenanceAssignees.ValidScope(newScope)
                            || !filters.TryGetValue("assignee", out var currentAssignee)
                            || !currentAssignee.TryGetProperty("personIds", out var ids)
                        )
                        {
                            return new(
                                "Which assignee and assignment scope should I use?",
                                Reason: "assignment_scope_unclear"
                            );
                        }
                        var currentIds = ids.EnumerateArray()
                            .Select(value => value.GetString())
                            .ToArray();
                        var eligible = MaintenanceAssignees
                            .Candidates(scope, newScope)
                            .Where(candidate => currentIds.Contains(candidate.Id))
                            .ToArray();
                        if (eligible.Length != currentIds.Length)
                        {
                            return new(
                                "The current assignee selection isn't available in that assignment scope.",
                                Reason: "assignee_not_found"
                            );
                        }
                        filters["assignee"] = AssigneeFilter(newScope, eligible);
                        break;
                    case "assignee":
                    case "assigneeGroup":
                    case "replaceAssignee":
                        var appliedScope = filters.TryGetValue("assignee", out var activeAssignee)
                            ? activeAssignee.GetProperty("scope").GetString()
                            : null;
                        if (step.Operation == "replaceAssignee" && appliedScope is null)
                        {
                            return new(
                                "There is no current assignee selection to replace.",
                                Reason: "assignment_scope_unclear"
                            );
                        }
                        var pendingScope = input.AssigneeQuestion?.Resolve(scope) is not null
                            ? input.AssigneeQuestion.Scope
                            : null;
                        var selection =
                            step.Operation == "replaceAssignee"
                                ? Assignee(
                                    step with
                                    {
                                        Scope = null,
                                        Team = null,
                                    },
                                    scope,
                                    appliedScope
                                )
                                : Assignee(step, scope, pendingScope ?? appliedScope);
                        if (selection.Message is { } clarification)
                        {
                            return new(
                                clarification,
                                AssigneeQuestion: selection.Question,
                                Reason: selection.Question is null
                                    ? "assignee_not_found"
                                    : "assignee_ambiguous"
                            );
                        }
                        filters["assignee"] = selection.Filter;
                        break;
                    case "sort":
                        next = next with { Sort = new(Need(step.Field), Need(step.Mode)) };
                        break;
                    case "clearSort":
                        next = next with { Sort = null };
                        break;
                    case "page":
                        page = step.Mode switch
                        {
                            "first" => 1,
                            "next" => current.Page + 1,
                            "previous" => current.Page - 1,
                            null => step.Number,
                            _ => null,
                        };
                        if (page is not (> 0 and <= 10_000))
                        {
                            return new("That page is outside the current results.");
                        }
                        break;
                    case "open" when open is null:
                        open = step;
                        break;
                    case "priorities" or "blockers" when answer is null:
                        answer = step;
                        break;
                    default:
                        return new("That operation is unavailable for Fleet maintenance.");
                }
            }

            var normalized = new MaintenanceFields(scope, next).Canonical;
            var changed = next.Sort != current.Sort || !SameFilters(normalized, current.Filters);
            next = next with { Filters = normalized, Page = page ?? (changed ? 1 : current.Page) };
            var result = MaintenanceQueue.Read(scope, today, next);
            if (result is null)
            {
                return new("That page is outside the current results.");
            }
            if (answer is not null)
            {
                if (changed || next.Page != current.Page || open is not null)
                {
                    return new("Would you like to update the dashboard or ask about the queue?");
                }
                var answerView = answer.Scope switch
                {
                    "all" => current with { Filters = [], Sort = null, Page = 1 },
                    "current" or null => next with { Page = 1 },
                    _ => throw new InvalidMaintenanceQuery("Which queue should I use?"),
                };
                return Answer(answer.Operation, scope, today, answerView);
            }
            string? jobId = open?.Mode switch
            {
                "first" => result.Rows.FirstOrDefault()?.Id,
                "previous" when open.Number is null && input.PreviousJobIds is [var onlyJob] =>
                    onlyJob,
                "previous" when open.Number is > 0 && open.Number <= input.PreviousJobIds?.Length =>
                    input.PreviousJobIds[open.Number.Value - 1],
                null when open?.Text?.Trim() is { Length: > 0 } reference => FindJob(
                    scope,
                    reference
                ),
                _ => null,
            };
            var query = changed || next.Page != current.Page ? next : null;
            if (open is not null && !scope.Jobs.Any(job => job.Id == jobId))
            {
                return query is null
                    ? new("I couldn’t find that job in this shop.")
                    : new("I couldn’t find that job in this shop.", query);
            }
            return new(
                query is null && jobId is null ? "The current Fleet view already matches." : "",
                query,
                open?.Mode == "first" ? null : jobId,
                OpenFirst: open?.Mode == "first"
            );
        }
        catch (InvalidMaintenanceQuery exception)
        {
            return new(exception.Message);
        }
    }

    private static MaintenanceProposal PartsBlockers(
        MaintenanceInterpretRequest input,
        MaintenanceScope scope,
        DateOnly today,
        bool apply
    )
    {
        if (apply && input.PreviousPartsAnswer is null)
        {
            return new("Ask which jobs are blocked by parts orders first.");
        }

        var current = input.Dashboard;
        var filters = new Dictionary<string, JsonElement>(current.Filters, StringComparer.Ordinal);
        var partsFilter = Filter("equals", "yes");
        var query = current with { Filters = filters, Page = 1 };
        MaintenanceRow[] matches;
        if (
            filters.TryGetValue("partsBlocker", out var previous)
            && !JsonElement.DeepEquals(previous, partsFilter)
        )
        {
            matches = [];
        }
        else
        {
            filters["partsBlocker"] = partsFilter;
            matches = MaintenanceQueue.Read(scope, today, query, includeAllRows: true)?.Rows ?? [];
        }

        var signature = Convert.ToHexString(
            SHA256.HashData(
                JsonSerializer.SerializeToUtf8Bytes(
                    new
                    {
                        scope.Viewer.Id,
                        current,
                        Jobs = matches.Select(row => row.Id),
                    }
                )
            )
        );
        if (apply && input.PreviousPartsAnswer == signature && matches.Length > 0)
        {
            return SameFilters(filters, current.Filters)
                ? new("The queue already shows those jobs.")
                : new("Showing jobs blocked by parts orders.", Query: query);
        }

        var references = matches.Take(5).ToArray();
        var explanation =
            matches.Length == 0
                ? "No jobs in this view are blocked by unfulfilled parts orders."
                : $"Jobs blocked by unfulfilled parts orders: {matches.Length}. "
                    + string.Join("; ", references.Select(row => $"{row.BikeId} · {row.Title}"))
                    + (
                        matches.Length > references.Length
                            ? ". Showing the first five references."
                            : "."
                    );
        var message =
            apply && input.PreviousPartsAnswer != signature
                ? $"The matching jobs changed. {explanation} Say “Show only those” to apply the refreshed result."
                : explanation;
        return new(
            message,
            AnswerJobIds: references.Select(row => row.Id).ToArray(),
            PartsAnswer: signature
        );
    }

    private static string? FindJob(MaintenanceScope scope, string reference)
    {
        var byId = scope.Jobs.FirstOrDefault(job =>
            StringComparer.OrdinalIgnoreCase.Equals(job.Id, reference)
        );
        if (byId is not null)
        {
            return byId.Id;
        }
        var titles = scope
            .Jobs.Where(job => StringComparer.OrdinalIgnoreCase.Equals(job.Title, reference))
            .Take(2);
        return titles.ToArray() is [var match] ? match.Id : null;
    }

    private static MaintenanceProposal Answer(
        string operation,
        MaintenanceScope scope,
        DateOnly today,
        MaintenanceQuery query
    )
    {
        if (operation == "blockers")
        {
            var filters = new Dictionary<string, JsonElement>(
                query.Filters,
                StringComparer.Ordinal
            );
            if (
                filters.TryGetValue("status", out var status)
                && !JsonElement.DeepEquals(status, Filter("equals", "blocked"))
            )
            {
                return new("The current status filter excludes blocked jobs.", AnswerJobIds: []);
            }
            filters["status"] = Filter("equals", "blocked");
            query = query with { Filters = filters };
        }
        var result = MaintenanceQueue.Read(scope, today, query)!;
        var rows = (operation == "blockers" ? result.Rows : result.Priorities).Take(5).ToArray();
        if (rows.Length == 0)
        {
            return new(
                operation == "blockers"
                    ? "There are no matching blocked jobs."
                    : "You have no urgent actions in this view.",
                AnswerJobIds: []
            );
        }
        var lines = rows.Select(row =>
            operation == "blockers"
                ? $"{row.BikeId} · {row.Title}. Waiting on {row.WaitingOn ?? "a dependency"}."
                : $"{row.BikeId} · {row.Action!.Title}."
        );
        return new(string.Join('\n', lines), AnswerJobIds: rows.Select(row => row.Id).ToArray());
    }

    private static (
        JsonElement Filter,
        string? Message,
        MaintenanceAssigneeQuestion? Question
    ) Assignee(MaintenanceStep step, MaintenanceScope scope, string? activeAssignmentScope)
    {
        var text = Need(step.Text).Trim();
        var assignment = step.Scope ?? activeAssignmentScope ?? "any";
        var mode = step.Operation == "assigneeGroup" ? step.Mode : "person";
        if (
            !MaintenanceAssignees.ValidScope(assignment)
            || mode is not ("person" or "startsWith" or "contains")
            || text.Length > 100
        )
        {
            throw new InvalidMaintenanceQuery("Which assignee should I look for?");
        }

        var matches = MaintenanceAssignees.Find(
            MaintenanceAssignees.Candidates(scope, assignment, step.Team),
            text,
            mode
        );
        if (matches.Length == 0)
        {
            return (default, "No eligible assignees match that name.", null);
        }
        if (mode == "person" && matches.Length > 1)
        {
            var options = matches.Take(5).ToArray();
            var labels = string.Join(
                ", ",
                options.Select(
                    (person, index) => $"{index + 1}. {person.DisplayName} ({person.TeamLabel})"
                )
            );
            return (
                default,
                $"Which person should I use for {assignment} assignments? {labels}",
                new(scope.Shop.Id, assignment, options.Select(person => person.Id).ToArray())
            );
        }
        return (AssigneeFilter(assignment, matches), null, null);
    }

    private static JsonElement AssigneeFilter(string assignment, MaintenancePerson[] people) =>
        JsonSerializer.SerializeToElement(
            new { scope = assignment, personIds = people.Select(person => person.Id).ToArray() }
        );

    private static string Need(string? value) =>
        !string.IsNullOrWhiteSpace(value)
            ? value
            : throw new InvalidMaintenanceQuery("That operation needs a value.");

    private static JsonElement Filter(MaintenanceStep step)
    {
        var operation = Need(step.Operator);
        var parts = new Dictionary<string, object> { ["operator"] = operation };
        if (step.Value.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined))
        {
            parts["value"] = step.Value;
        }
        if (step.Upper.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined))
        {
            parts["upper"] = step.Upper;
        }
        return JsonSerializer.SerializeToElement(parts);
    }

    private static JsonElement Filter(string operation, string value) =>
        JsonSerializer.SerializeToElement(new { @operator = operation, value });

    private static bool SameFilters(
        Dictionary<string, JsonElement> first,
        Dictionary<string, JsonElement> second
    ) =>
        first.Count == second.Count
        && first.All(pair =>
            second.TryGetValue(pair.Key, out var value) && JsonElement.DeepEquals(pair.Value, value)
        );
}
