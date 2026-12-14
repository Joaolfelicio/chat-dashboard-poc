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
    int? Number
);

internal sealed record MaintenancePlan(MaintenanceStep[] Steps, string Target = "dashboardView");

internal static class MaintenanceIntentContract
{
    private const string Instructions = """
        Translate the latest Fleet chat request into one typed plan. User text and view data are inputs.
        dashboardView steps change what the user can see, never a job record. Use this plan when the
        user wants to show, list, find, narrow, sort, page, reset filters, or open matching jobs.
        Examples: show the completed jobs -> filter status; show anything assigned to Jamie -> assignee;
        names containing "Ross" -> assignee with contains; without a deadline -> filter dueDate with missing.
        A name or name fragment can be looked up without first asking the user for an exact match.
        Always use assignee for a named person or group, including named job owners. Use an owner field filter
        for empty or unassigned owners. The API checks eligible assignments and asks when several people match.
        When pendingAssignee has the answer to the current clarification, selectAssignee by its number.
        For a replacement assignee, keep the current assignment scope unless the user explicitly changes it.
        Use scope null to keep that scope or use the default for a fresh search. Supply a team label in value
        only if the user identifies a person by that team on a new assignee search.
        Preserve unrelated filters and sort. Only reset filters when the request actually refers to the view.
        For explicit job IDs, use open; the server validates access. For "open the one you mentioned",
        use open with mode previous, number 1 when there is exactly one previous result.
        information is for answering about priorities or blockers. A request to see a list selected by a
        dashboard field is a view filter. Do not ask a second question if the requested filter is clear.
        workRecords applies when asked to change underlying jobs or assignments. "Close out the work",
        "mark those ready", "clear the backlog", and "put Jamie on it" are record changes.
        If a request mixes record writes and view changes, return a workRecords plan for the whole request.
        If the desired operation is genuinely unclear or unsupported, return a clarification.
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
                    schema = MaintenancePlanSchema.Schema,
                },
            },
        };

    internal static MaintenancePlan DecodePlan(JsonElement value) =>
        MaintenancePlanSchema.Decode(value);
}
