using System.Text.Json;

namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceProposal(
    string Message,
    MaintenanceQuery? Query = null,
    string? DetailJobId = null,
    string[]? AnswerJobIds = null,
    bool OpenFirst = false
);

internal static class MaintenanceInterpretation
{
    internal static MaintenanceProposal Apply(
        MaintenancePlan plan,
        MaintenanceInterpretRequest input,
        MaintenanceScope scope,
        DateOnly today
    )
    {
        if (plan.Steps is not { Length: > 0 and <= 12 } || plan.Steps.Any(step => step is null))
        {
            return new("Which Fleet change would you like?");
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
                                : "Which Fleet change would you like?"
                        );
                    case "filter":
                        filters[Need(step.Field)] = Filter(step);
                        break;
                    case "clearFilter":
                        filters.Remove(Need(step.Field));
                        break;
                    case "clearAll":
                        filters.Clear();
                        break;
                    case "assignee":
                        var selection = Assignee(step, scope);
                        if (selection.Message is { } clarification)
                        {
                            return new(clarification);
                        }
                        filters["assignee"] = JsonSerializer.SerializeToElement(
                            selection.Filter,
                            JsonSerializerOptions.Web
                        );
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
                "previous" when open.Number is > 0 && open.Number <= input.PreviousJobIds?.Length =>
                    input.PreviousJobIds[open.Number.Value - 1],
                null => open?.Text?.Trim(),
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

    private static (object? Filter, string? Message) Assignee(
        MaintenanceStep step,
        MaintenanceScope scope
    )
    {
        var text = Need(step.Text).Trim();
        var assignment = step.Scope ?? "any";
        var mode = step.Mode ?? "person";
        if (
            !MaintenanceAssignees.ValidScope(assignment)
            || mode is not ("person" or "startsWith" or "contains")
            || text.Length > 100
        )
        {
            throw new InvalidMaintenanceQuery("Which assignee should I look for?");
        }

        var matches = MaintenanceAssignees.Find(
            MaintenanceAssignees.Candidates(scope, assignment),
            text,
            mode
        );
        if (mode == "person" && step.Value.ValueKind == JsonValueKind.String)
        {
            var team = step.Value.GetString()?.Trim();
            matches = matches
                .Where(person => StringComparer.OrdinalIgnoreCase.Equals(person.TeamLabel, team))
                .ToArray();
        }
        if (matches.Length == 0)
        {
            return (null, "No eligible assignees match that name.");
        }
        if (mode == "person" && matches.Length > 1)
        {
            var labels = string.Join(
                ", ",
                matches.Take(5).Select(person => $"{person.DisplayName} ({person.TeamLabel})")
            );
            return (null, $"Which person should I use for {assignment} assignments? {labels}");
        }
        return (
            new { scope = assignment, personIds = matches.Select(person => person.Id).ToArray() },
            null
        );
    }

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
