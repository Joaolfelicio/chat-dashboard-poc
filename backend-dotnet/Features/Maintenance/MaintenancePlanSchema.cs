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
    private static readonly Step[] DashboardSteps =
    [
        new(
            "filter",
            ("field", Fields),
            ("operator", Choice("equals", "contains", "atLeast", "atMost", "between", "missing")),
            ("value", TextOrNumber),
            ("upper", TextOrNumber)
        ),
        new(
            "clearFilter",
            (
                "field",
                Choice([.. MaintenanceFields.Definitions.Select(field => field.Id), "assignee"])
            )
        ),
        new("resetViewFilters"),
        new(
            "assignee",
            ("text", String),
            ("scope", Optional(Choice("any", "job", "checklist", "partsOrder"))),
            ("mode", Choice("person", "startsWith", "contains")),
            ("value", Optional(String))
        ),
        new("selectAssignee", ("number", Integer)),
        new("sort", ("field", Fields), ("mode", Choice("ascending", "descending"))),
        new("clearSort"),
        new("page", ("mode", Optional(Choice("next", "previous"))), ("number", Optional(Integer))),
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
    ];
    private static readonly Step[] ClarificationSteps = [new("clarify", ("text", String))];

    internal static object Schema { get; } =
        Object(
            (
                "plan",
                AnyOf(
                    Plan("dashboardView", DashboardSteps),
                    Plan("information", InformationSteps),
                    Plan("clarification", ClarificationSteps),
                    Plan("workRecords", [])
                )
            )
        );

    internal static MaintenancePlan Decode(JsonElement value)
    {
        PlanJson.RequireShape(value, "plan");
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
            return new([], target);
        }

        PlanJson.RequireShape(plan, "target", "steps");
        var approved = target switch
        {
            "dashboardView" => DashboardSteps,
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
                return JsonRequest.Decode<MaintenanceStep>(step);
            });
        return new(steps.ToArray(), target);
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
