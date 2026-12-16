using System.Text.Json;

namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceTurn(string Role, string Text);

internal sealed record MaintenanceInterpretRequest(
    string TemplateId,
    string Message,
    MaintenanceQuery Dashboard,
    MaintenanceTurn[]? RecentMessages = null,
    string[]? PreviousJobIds = null,
    MaintenanceAssigneeQuestion? AssigneeQuestion = null,
    string? PreviousPartsAnswer = null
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
        settings. Use partsBlockers to answer which jobs in the current view are blocked by open parts orders.
        A read-only partsBlockers step does not change the dashboard. Use applyPartsAnswer only when the user
        asks to show or filter to the jobs from the previous partsBlockers answer. The API revalidates that answer.
        Completing, closing or reassigning actual work
        uses workRecords, even when paired with a view change. information answers priorities or blockers.

        Route an unlabeled name in a filter request to assignee, even if it sounds unusual or you
        do not recognize it. For "filter to Zorvella", use assignee with text Zorvella and scope null.
        The API resolves authorized names and reports no match without editing. Use jobTitle only
        when the user asks for a job title or title text.
        "Parts things Alex has" means parts orders assigned to Alex, using scope partsOrder.
        For example: {"operation":"assignee","text":"Alex","scope":"partsOrder","team":null}.
        "Only fulfilled ones" in that view adds a partsOrder.state equals fulfilled filter. Preserve
        the existing assignee scope and person. Do not add a name lookup or clear an existing filter
        for a status-only follow-up. A valid scope and status may match no jobs.

        Use assignee when the user means one person. Put only the name or name fragment in text.
        "First-named Jamie from Dispatch" means assignee with text Jamie and team Dispatch.
        Use assigneeGroup only when the user explicitly wants every matching person, such as all names
        starting with or containing Jamie. A partial name alone is a singular search.
        Team identifies a department in the latest user request. Copy an earlier team's name only if
        the user explicitly asks for the same team. Scope identifies the assignment relationship.
        "Morgan in Parts" is team Parts. "Morgan assigned to parts orders" is scope partsOrder.
        When the user specifies no assignment relationship, use scope null. A fresh lookup then finds
        all assignments. Phrases like "what's on Casey's plate" and "Casey's jobs" use scope null.
        Use ownerOnly when the user specifically says they own the jobs or are the job owner.
        Use selectAssignee only to choose a pending, numbered option. Leave scope null to keep the
        question's scope. Supply a scope only when the user explicitly changes it.
        With an applied selection, use replaceAssignee when the user gives another name and keeps the
        assignment scope, without specifying a new team. The API replaces the person, preserving only
        the assignment scope. Use rescopeAssignee for the same selection with a different assignment type.
        Example replacement step: {"operation":"replaceAssignee","text":"Jamie Torres"}.
        Example scope-only step: {"operation":"rescopeAssignee","scope":"partsOrder"}.

        "Unassigned" without an established assignment type uses clarification with assignmentScopeQuestion.
        Use unassigned only when the user established ownerOnly, checklist, or partsOrder scope.
        Examples of exact dashboardView steps:
        - "Show me the overdue jobs" -> {"operation":"deadlineState","mode":"overdue"}.
        - "Only blocked on this list" -> {"operation":"headlineStatus","mode":"blocked"}.
        - "Show completed work" -> {"operation":"headlineStatus","mode":"complete"}.
        - "Only jobs marked Overdue" -> {"operation":"headlineStatus","mode":"markedOverdue"}.
        The generic filter operation never represents headline status or deadline state. Deadline includes
        jobs whose date has passed and are still blocked. Only an explicit request for the Overdue label
        uses markedOverdue.
        Adding a status or deadline filter preserves the other field even when their intersection is empty.
        A clearFilter step requires the user to ask to remove or replace that field. Use resetViewFilters
        only when the user asks to clear the filters as a whole.
        Sort only by the requested field. Unqualified due date means the job deadline. A child deadline
        requires explicitly asking for the checklist or parts deadline. Completion date and creation date
        are different from due date. If the requested sort is unavailable, use clarification with sortUnavailable.
        Queue pages and job detail are separate actions. A request mentioning a page (also "pg")
        changes pagination, even if it says first or uses a correction. Preserve filters and sort.
        "Back to page one" -> {"operation":"page","mode":"first","number":null}.
        "Page five" -> {"operation":"page","mode":null,"number":5}.
        "Open the first job on this page" -> {"operation":"open","mode":"first","text":null,"number":null}.
        "Open the second one you listed" -> {"operation":"open","mode":"previous","text":null,"number":2}.
        Use open only for a clear request to see a job's details. An explicit job ID or exact title goes
        in text. A prior answer reference uses previous. A missing external ticket is not a local job.

        If the user only asks which rows are "waiting" and there is no established meaning, ask
        whether they mean waiting for parts or a different blocker. Do not answer before they specify.
        Waiting on me asks for personal priorities; waiting for parts uses partsBlockers.
        Questions about available filters use clarification when the action is unclear.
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
                                    .Select(id => scope.People[id].DisplayName),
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
                    hasPreviousPartsAnswer = request.PreviousPartsAnswer is not null,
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
