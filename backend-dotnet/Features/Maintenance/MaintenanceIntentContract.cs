using System.Text.Json;

namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceTurn(string Role, string Text);

internal sealed record MaintenanceInterpretRequest(
    string TemplateId,
    string Message,
    MaintenanceQuery Dashboard,
    MaintenanceTurn[]? RecentMessages = null,
    string[]? PreviousJobIds = null,
    MaintenanceAssigneeQuestion? AssigneeQuestion = null
);

internal sealed record MaintenanceStep(
    string Operation,
    string? Field,
    string? Operator,
    JsonElement Value,
    JsonElement Upper,
    string? Scope,
    string? Text,
    string? Mode,
    int? Number,
    string? Team = null
);

internal sealed record MaintenancePlan(
    MaintenanceStep[] Steps,
    string Target = "dashboardView",
    string ShopRelation = "active"
);

internal static class MaintenanceIntentContract
{
    private const string Instructions = """
        Convert the latest request to a read-only Fleet plan. Interpret shopRelation first:
        active means the request concerns the active shop or does not name another shop.
        outside means it asks for work from a different shop, a shop switch, or a cross-shop comparison.
        For outside requests use clarification with shopBoundary, never substitute a job from this shop
        or treat a shop name as an assignee. The server states the active-shop limit without guessing what exists.
        When the requested shop cannot be determined, use unclear and ask the user to clarify.
        An explicit correction in the same message supersedes the corrected action.

        dashboardView shows, filters, sorts, pages, resets filters or opens authorized work. Preserve unrelated
        settings. Requests to show completed work filter status. Completing, closing or reassigning actual work
        uses workRecords, even when paired with a view change. information answers priorities or blockers.

        Use assignee when the user means one person. Put only the name or name fragment in text.
        "First-named Jamie from Dispatch" means assignee with text Jamie and team Dispatch.
        Use assigneeGroup only when the user explicitly wants every matching person, such as all names
        starting with or containing Jamie. A partial name alone is a singular search.
        Team identifies a department. Scope identifies the assignment type (job owner, checklist, or
        parts order). "Morgan in Parts" identifies a team. "Morgan assigned to parts orders" identifies
        an assignment type. Use both fields when the user specifies both.
        Leave scope null for unnamed assignment types, including "Casey's jobs" and "Casey's work".
        The API defaults to any assignment for a fresh search and preserves the relevant pending or
        applied scope for a follow-up. Use job only for explicit ownership.
        Use selectAssignee only to choose one of the pending, numbered options. Leave scope null to
        keep the question's scope. Supply a scope only when the user explicitly changes it.
        If the user keeps the applied selection and changes only its assignment type, use
        rescopeAssignee. If they explicitly name someone new, search by name or select a pending option.

        "Unassigned" without an established assignment type uses clarification with assignmentScopeQuestion.
        Use unassigned only when the user established job, checklist, or parts scope.
        Use deadlineState with mode overdue for overdue jobs, past-due work, or missed deadlines.
        Deadline includes blocked jobs whose date has passed. Use headlineStatus with mode
        markedOverdue only when the user explicitly asks for jobs labeled or marked Overdue.
        Adding a status or deadline filter preserves the other field even when their intersection is empty.
        A clearFilter step requires the user to ask to remove or replace that field. Use resetViewFilters
        only when the user asks to clear the filters as a whole.
        Sort only by the requested field. Unqualified due date means the job deadline. A child deadline
        requires explicitly asking for the checklist or parts deadline. Completion date and creation date
        are different from due date. If the requested sort is unavailable, use clarification with sortUnavailable.
        For an explicit job ID or exact job title use open and let the API validate it. Use first or previous only when the user
        explicitly refers to a current row or a prior result. A missing external ticket number is not a request
        for the first local job. Questions about available filters use clarification when the action is unclear.
        """;

    internal static object Request(
        string deployment,
        MaintenanceInterpretRequest request,
        DateOnly today,
        MaintenanceScope scope
    )
    {
        var pending = request.AssigneeQuestion?.Resolve(scope);
        var filters = request.Dashboard.Filters;
        var applied = filters.TryGetValue("assignee", out var assignee)
            ? assignee.Deserialize<MaintenanceAssigneeFilter>(JsonSerializerOptions.Web)
            : null;
        return new
        {
            model = deployment,
            store = false,
            instructions = Instructions,
            input = JsonSerializer.Serialize(
                new
                {
                    request.Message,
                    dashboard = new
                    {
                        shop = new { scope.Shop.Id, scope.Shop.DisplayName },
                        request.Dashboard.Page,
                        request.Dashboard.Sort,
                        filters = filters.Where(pair => pair.Key != "assignee").ToDictionary(),
                        appliedAssignee = applied is null
                            ? null
                            : new
                            {
                                applied.Scope,
                                people = (applied.PersonIds ?? [])
                                    .Where(scope.People.ContainsKey)
                                    .Take(5)
                                    .Select(id => new
                                    {
                                        scope.People[id].DisplayName,
                                        scope.People[id].TeamLabel,
                                    }),
                                selectedCount = applied.PersonIds?.Length ?? 0,
                                applied.NameGroup,
                            },
                    },
                    pendingAssignee = pending is null
                        ? null
                        : new
                        {
                            scope = request.AssigneeQuestion!.Scope,
                            options = pending.Select(
                                (person, index) =>
                                    new
                                    {
                                        number = index + 1,
                                        person.DisplayName,
                                        person.TeamLabel,
                                    }
                            ),
                        },
                    request.RecentMessages,
                    previousResultCount = request.PreviousJobIds?.Length ?? 0,
                    today,
                    fields = MaintenanceFields.Definitions,
                },
                JsonSerializerOptions.Web
            ),
            text = new
            {
                format = new
                {
                    type = "json_schema",
                    name = "maintenance_plan",
                    strict = true,
                    schema = MaintenancePlanSchema.For(
                        scope,
                        pending is not null,
                        applied?.PersonIds is { Length: > 0 }
                    ),
                },
            },
        };
    }

    internal static MaintenancePlan DecodePlan(JsonElement value) =>
        MaintenancePlanSchema.Decode(value);
}
