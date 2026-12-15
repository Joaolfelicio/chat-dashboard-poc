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

        Use assignee for named people or groups, including owners. Put only the person's name or name fragment
        in text. "Jobs Rowan owns" is text Rowan, scope job, team null. "Jamie on the checklist" is
        text Jamie, scope checklist, team null. A role like owner, checklist or parts is scope, never team.
        Use team only for a separately requested department, such as "Jamie from Dispatch".
        For a new lookup without a scope, reuse the pending question's scope or existing filter scope.
        When the user chooses an offered assignee use selectAssignee by option number. Leave scope null
        to preserve the question's scope. If they also explicitly change scope, supply the new scope. To change the scope of an already
        applied assignee without changing the person, use rescopeAssignee.
        "Rowan's jobs" or "show Rowan's work" does not specify ownership. For a fresh named search use any
        unless ownership or a child assignment type is explicitly requested. For a replacement with no new
        scope, leave scope null so the server preserves the applied assignment type.
        If unsure which person or assignment scope to use, clarify and leave the view unchanged.

        "Unassigned" without an established assignment type uses clarification with assignmentScopeQuestion.
        Use unassigned only when the user established job, checklist, or parts scope.
        An added filter intersects existing conditions. Status and deadlineState are different fields
        and can appear together. Do not drop one when adding the other, even if the result may be empty.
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
    ) =>
        new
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
                        filters = request.Dashboard.Filters.ToDictionary(
                            pair => pair.Key,
                            pair =>
                                pair.Key == "assignee"
                                    ? JsonSerializer.SerializeToElement(
                                        new
                                        {
                                            scope = pair.Value.GetProperty("scope").GetString(),
                                            selectedCount = pair
                                                .Value.GetProperty("personIds")
                                                .GetArrayLength(),
                                        }
                                    )
                                    : pair.Value
                        ),
                    },
                    pendingAssignee = request.AssigneeQuestion?.Resolve(scope) is { } pending
                        ? new
                        {
                            scope = request.AssigneeQuestion.Scope,
                            options = pending.Select(
                                (person, index) =>
                                    new
                                    {
                                        number = index + 1,
                                        person.DisplayName,
                                        person.TeamLabel,
                                    }
                            ),
                        }
                        : null,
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
                    schema = MaintenancePlanSchema.For(scope),
                },
            },
        };

    internal static MaintenancePlan DecodePlan(JsonElement value) =>
        MaintenancePlanSchema.Decode(value);
}
