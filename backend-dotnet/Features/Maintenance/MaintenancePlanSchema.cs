using System.Text.Json;
using DashboardPort.Features.Assistant.Interpret.Structured;
using DashboardPort.Http;

namespace DashboardPort.Features.Maintenance;

internal static class MaintenancePlanSchema
{
    private sealed record Step(string Operation, params (string Name, object Schema)[] Properties);

    private static readonly object String = new { type = "string" };
    private static readonly object Integer = new { type = "integer" };
    private static readonly object TextOrNumber = new
    {
        type = new[] { "string", "integer", "null" },
    };
    private static readonly object Fields = Choice(
        MaintenanceFields.Definitions.Select(field => field.Id).ToArray()
    );
    private static readonly object AssignmentScope = Choice(
        "any",
        "ownerOnly",
        "checklist",
        "partsOrder"
    );
    private static readonly object FilterFields = Choice(
        MaintenanceFields
            .Definitions.Where(field =>
                field.Id is not ("owner" or "status" or "deadlineState" or "title")
            )
            .Select(field => field.Id)
            .ToArray()
    );

    private static Step[] DashboardSteps(object team) =>
        [
            new(
                "filter",
                ("field", FilterFields),
                (
                    "operator",
                    Choice("equals", "contains", "atLeast", "atMost", "between", "missing")
                ),
                ("value", TextOrNumber),
                ("upper", TextOrNumber)
            ),
            new("jobTitle", ("text", String), ("mode", Choice("equals", "contains"))),
            new("deadlineState", ("mode", Choice("overdue", "notOverdue"))),
            new(
                "headlineStatus",
                (
                    "mode",
                    Choice("markedOverdue", "blocked", "atRisk", "dueSoon", "onTrack", "complete")
                )
            ),
            new(
                "clearFilter",
                (
                    "field",
                    Choice([.. MaintenanceFields.Definitions.Select(field => field.Id), "assignee"])
                )
            ),
            new("resetViewFilters"),
            new("applyPartsAnswer"),
            new("assignee", ("text", String), ("scope", Optional(AssignmentScope)), ("team", team)),
            new(
                "assigneeGroup",
                ("text", String),
                ("scope", Optional(AssignmentScope)),
                ("mode", Choice("startsWith", "contains")),
                ("team", team)
            ),
            new("replaceAssignee", ("text", String)),
            new("selectAssignee", ("number", Integer), ("scope", Optional(AssignmentScope))),
            new("unassigned", ("scope", Choice("ownerOnly", "checklist", "partsOrder"))),
            new("rescopeAssignee", ("scope", AssignmentScope)),
            new("sort", ("field", Fields), ("mode", Choice("ascending", "descending"))),
            new("clearSort"),
            new(
                "page",
                ("mode", Optional(Choice("first", "next", "previous"))),
                ("number", Optional(Integer))
            ),
            new(
                "open",
                ("mode", Optional(Choice("first", "previous"))),
                ("text", Optional(String)),
                ("number", Optional(Integer))
            ),
        ];

    private static readonly Step[] InformationSteps =
    [
        new("priorities", ("scope", Optional(Choice("current", "all")))),
        new("blockers", ("scope", Optional(Choice("current", "all")))),
        new("partsBlockers"),
    ];
    private static readonly Step[] ClarificationSteps =
    [
        new("clarify", ("text", String)),
        new("shopBoundary"),
        new("sortUnavailable"),
        new("assignmentScopeQuestion"),
    ];

    internal static object For(
        MaintenanceScope scope,
        bool hasPendingAssignee,
        bool hasAppliedAssignee
    )
    {
        var teams = MaintenanceAssignees
            .Candidates(scope, "any")
            .Select(person => person.TeamLabel)
            .OfType<string>()
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
        var team = teams.Length == 0 ? new { type = "null" } : Optional(Choice(teams));
        var dashboardSteps = DashboardSteps(team)
            .Where(step =>
                step.Operation switch
                {
                    "selectAssignee" => hasPendingAssignee,
                    "replaceAssignee" or "rescopeAssignee" => hasAppliedAssignee,
                    _ => true,
                }
            );
        return Object(
            ("shopRelation", Choice("active", "outside", "unclear")),
            (
                "plan",
                AnyOf(
                    Plan("dashboardView", dashboardSteps.ToArray()),
                    Plan("information", InformationSteps),
                    Plan("clarification", ClarificationSteps),
                    Plan("workRecords", [])
                )
            )
        );
    }

    internal static MaintenancePlan Decode(JsonElement value)
    {
        PlanJson.RequireShape(value, "shopRelation", "plan");
        var shopRelation = PlanJson.Choice(value, "shopRelation", "active", "outside", "unclear");
        var plan = value.GetProperty("plan");
        var target = PlanJson.Choice(
            plan,
            "target",
            "dashboardView",
            "information",
            "clarification",
            "workRecords"
        );
        if (target == "workRecords")
        {
            PlanJson.RequireShape(plan, "target");
            return new([], target, shopRelation);
        }

        PlanJson.RequireShape(plan, "target", "steps");
        var approved = target switch
        {
            "dashboardView" => DashboardSteps(Optional(String)),
            "information" => InformationSteps,
            _ => ClarificationSteps,
        };
        var steps = PlanJson
            .Items(plan, "steps", 12)
            .Select(step =>
            {
                var operation = PlanJson.Text(step, "operation");
                var definition = approved.FirstOrDefault(candidate =>
                    candidate.Operation == operation
                ) ?? throw new JsonException("Step is not supported by the plan target.");
                PlanJson.RequireShape(
                    step,
                    ["operation", .. definition.Properties.Select(property => property.Name)]
                );
                var decoded = JsonRequest.Decode<MaintenanceStep>(step);
                return decoded.Scope == "ownerOnly" ? decoded with { Scope = "job" } : decoded;
            });
        return new(steps.ToArray(), target, shopRelation);
    }

    private static object Plan(string target, Step[] steps) =>
        steps.Length == 0
            ? Object(("target", Choice(target)))
            : Object(
                ("target", Choice(target)),
                (
                    "steps",
                    new
                    {
                        type = "array",
                        items = AnyOf(
                            steps
                                .Select(step =>
                                    Object([
                                        ("operation", Choice(step.Operation)),
                                        .. step.Properties,
                                    ])
                                )
                                .ToArray()
                        ),
                    }
                )
            );

    private static object Choice(params string[] values) => new { type = "string", @enum = values };

    private static object Optional(object schema) => AnyOf(schema, new { type = "null" });

    private static object AnyOf(params object[] options) => new { anyOf = options };

    private static object Object(params (string Name, object Schema)[] fields) =>
        new
        {
            type = "object",
            properties = fields.ToDictionary(field => field.Name, field => field.Schema),
            required = fields.Select(field => field.Name).ToArray(),
            additionalProperties = false,
        };
}
