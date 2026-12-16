using System.Globalization;
using System.Text.Json;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceSort(string Field, string Direction);

internal sealed record MaintenanceField(
    string Id,
    string Label,
    string Kind,
    string[]? Values = null
);

internal sealed record FleetRowField(
    MaintenanceField Definition,
    Func<MaintenanceRow, IComparable?> Value
);

internal sealed record FleetChildField(
    MaintenanceField Definition,
    string Scope,
    Func<ChecklistStep, IComparable?>? Step = null,
    Func<PartsOrder, IComparable?>? Order = null
);

internal sealed class InvalidMaintenanceQuery(string message) : Exception(message);

internal sealed class MaintenanceFields
{
    private static readonly string[] statuses =
    [
        "overdue",
        "blocked",
        "atRisk",
        "dueSoon",
        "onTrack",
        "complete",
    ];
    private static readonly string[] priorities = ["high", "normal", "low"];
    private static readonly string[] checklistStates =
    [
        "pending",
        "inProgress",
        "blocked",
        "complete",
    ];
    private static readonly string[] orderStates =
    [
        "pending",
        "inProgress",
        "blocked",
        "fulfilled",
    ];
    private static readonly FleetRowField[] rowFields =
    [
        new(new("id", "Job ID", "text"), row => row.Id),
        new(new("bikeId", "Bike", "text"), row => row.BikeId),
        new(new("title", "Title", "text"), row => row.Title),
        new(new("status", "Status", "choice", statuses), row => row.Status),
        new(new("deadlineState", "Deadline", "choice", ["overdue", "notOverdue"]), row =>
            row.Overdue ? "overdue" : "notOverdue"
        ),
        new(new("partsBlocker", "Blocked by parts", "choice", ["yes", "no"]), row =>
            row.BlockedByParts ? "yes" : "no"
        ),
        new(new("dueDate", "Due date", "date"), row => row.DueDate),
        new(new("owner", "Job assignee", "text"), row => row.Assignee),
        new(new("waitingOn", "Waiting on", "text"), row => row.WaitingOn),
        new(new("checklistComplete", "Completed work", "number"), row => row.ChecklistComplete),
        new(new("checklistTotal", "Checklist size", "number"), row => row.ChecklistTotal),
        new(new("partsFulfilled", "Fulfilled orders", "number"), row => row.PartsFulfilled),
        new(new("partsTotal", "Parts orders", "number"), row => row.PartsTotal),
        new(new("action", "Personal action", "text"), row => row.Action?.Title),
        new(new("actionDueDate", "Personal deadline", "date"), row => row.Action?.Deadline),
    ];
    private static readonly FleetChildField[] childFields =
    [
        new(new("checklist.title", "Checklist title", "text"), "checklist", Step: child =>
            child.Title
        ),
        new(
            new("checklist.state", "Checklist state", "choice", checklistStates),
            "checklist",
            Step: child => Camel(child.WorkState)
        ),
        new(new("checklist.dueDate", "Checklist due date", "date"), "checklist", Step: child =>
            child.DueDate
        ),
        new(
            new("checklist.required", "Checklist required", "choice", ["yes", "no"]),
            "checklist",
            Step: child => child.Required ? "yes" : "no"
        ),
        new(new("partsOrder.title", "Order title", "text"), "partsOrder", Order: child =>
            child.Title
        ),
        new(
            new("partsOrder.state", "Order state", "choice", orderStates),
            "partsOrder",
            Order: child => Camel(child.OrderState)
        ),
        new(new("partsOrder.dueDate", "Order due date", "date"), "partsOrder", Order: child =>
            child.DueDate
        ),
        new(
            new("partsOrder.required", "Order required", "choice", ["yes", "no"]),
            "partsOrder",
            Order: child => child.Required ? "yes" : "no"
        ),
        new(
            new("partsOrder.priority", "Order priority", "choice", priorities),
            "partsOrder",
            Order: child => Camel(child.Priority)
        ),
        new(new("partsOrder.supplier", "Order supplier", "text"), "partsOrder", Order: child =>
            child.Supplier
        ),
    ];

    private readonly List<(FleetRowField Field, Criterion Rule)> rowRules = [];
    private readonly List<(FleetChildField Field, Criterion Rule)> childRules = [];
    private readonly MaintenanceAssigneeFilter? assignee;
    private readonly HashSet<string> personIds = new(StringComparer.Ordinal);
    private readonly MaintenanceSort? sort;
    private readonly bool descending;

    internal MaintenanceFields(MaintenanceScope scope, MaintenanceQuery query)
    {
        sort = query.Sort;
        descending = sort?.Direction == "descending";
        if (
            sort is not null
            && (!Sortable(sort.Field) || sort.Direction is not ("ascending" or "descending"))
        )
        {
            throw new InvalidMaintenanceQuery("That sort is unavailable.");
        }
        Canonical = new(query.Filters, StringComparer.Ordinal);
        foreach (var pair in query.Filters)
        {
            if (pair.Key == "assignee")
            {
                assignee = ResolveAssignees(scope, Decode<MaintenanceAssigneeFilter>(pair.Value));
                personIds.UnionWith(assignee.PersonIds!);
                Canonical[pair.Key] = JsonSerializer.SerializeToElement(
                    assignee,
                    new JsonSerializerOptions(JsonSerializerDefaults.Web)
                    {
                        DefaultIgnoreCondition = System
                            .Text
                            .Json
                            .Serialization
                            .JsonIgnoreCondition
                            .WhenWritingNull,
                    }
                );
                continue;
            }

            if (rowFields.FirstOrDefault(field => field.Definition.Id == pair.Key) is { } row)
            {
                rowRules.Add(
                    (row, Criterion.Parse(row.Definition, Decode<RawCriterion>(pair.Value)))
                );
            }
            else if (
                childFields.FirstOrDefault(field => field.Definition.Id == pair.Key) is { } child
            )
            {
                childRules.Add(
                    (child, Criterion.Parse(child.Definition, Decode<RawCriterion>(pair.Value)))
                );
            }
            else
            {
                throw new InvalidMaintenanceQuery("That filter is unavailable.");
            }
        }
    }

    internal static MaintenanceField[] Definitions { get; } =
        rowFields
            .Select(field => field.Definition)
            .Concat(childFields.Select(field => field.Definition))
            .ToArray();

    internal Dictionary<string, JsonElement> Canonical { get; }

    internal bool Matches(ServiceJob job, MaintenanceRow row, bool skipStatus = false) =>
        rowRules.All(rule =>
            (skipStatus && rule.Field.Definition.Id == "status")
            || rule.Rule.Matches(rule.Field.Value(row))
        )
        && (
            assignee is null
            || MaintenanceAssignees.Assignments(job, assignee.Scope).Any(personIds.Contains)
        )
        && MatchesChildren(job.ChecklistSteps, "checklist", (field, child) => field.Step!(child))
        && MatchesChildren(job.PartsOrders, "partsOrder", (field, child) => field.Order!(child));

    private bool MatchesChildren<T>(
        IEnumerable<T> items,
        string scope,
        Func<FleetChildField, T, IComparable?> get
    )
    {
        var rules = childRules.Where(rule => rule.Field.Scope == scope).ToArray();
        return rules.Length == 0
            || items.Any(item =>
                rules.All(rule =>
                    rule.Rule.Matches(get(rule.Field, item))
                    && (assignee?.Scope != scope || personIds.Contains(ChildAssignee(item) ?? ""))
                )
            );
    }

    private static string? ChildAssignee<T>(T child) =>
        child switch
        {
            ChecklistStep step => step.AssigneeId,
            PartsOrder order => order.AssigneeId,
            _ => null,
        };

    internal IEnumerable<(ServiceJob Job, MaintenanceRow Row)> Order(
        IEnumerable<(ServiceJob Job, MaintenanceRow Row)> rows,
        Func<MaintenanceRow, int> priority
    )
    {
        if (sort is null)
        {
            return rows.OrderBy(entry => priority(entry.Row))
                .ThenBy(entry => entry.Row.DueDate ?? DateOnly.MaxValue)
                .ThenBy(entry => entry.Row.Id, StringComparer.Ordinal);
        }
        return rows.OrderBy(entry => SortValue(entry.Job, entry.Row), new FieldComparer(descending))
            .ThenBy(entry => entry.Row.Id, StringComparer.Ordinal);
    }

    private IComparable? SortValue(ServiceJob job, MaintenanceRow row)
    {
        if (sort is null)
        {
            return null;
        }
        if (rowFields.FirstOrDefault(field => field.Definition.Id == sort.Field) is { } parent)
        {
            return parent.Value(row);
        }
        var field = childFields.Single(child => child.Definition.Id == sort.Field);
        var rules = childRules.Where(rule => rule.Field.Scope == field.Scope).ToArray();
        var values = field.Step is { } step
            ? job
                .ChecklistSteps.Where(child =>
                    rules.All(rule => rule.Rule.Matches(rule.Field.Step!(child)))
                    && (
                        assignee?.Scope != field.Scope || personIds.Contains(child.AssigneeId ?? "")
                    )
                )
                .Select(step)
            : job
                .PartsOrders.Where(child =>
                    rules.All(rule => rule.Rule.Matches(rule.Field.Order!(child)))
                    && (
                        assignee?.Scope != field.Scope || personIds.Contains(child.AssigneeId ?? "")
                    )
                )
                .Select(field.Order!);
        return values.Order(new FieldComparer(descending)).FirstOrDefault();
    }

    private static bool Sortable(string field) =>
        Definitions.Any(definition => definition.Id == field);

    private static MaintenanceAssigneeFilter ResolveAssignees(
        MaintenanceScope scope,
        MaintenanceAssigneeFilter filter
    )
    {
        if (
            !MaintenanceAssignees.ValidScope(filter.Scope)
            || (filter.PersonIds is null) == (filter.NameGroup is null)
        )
        {
            throw new InvalidMaintenanceQuery("Choose an assignee or a name group.");
        }

        var candidates = MaintenanceAssignees.Candidates(scope, filter.Scope);
        string[] ids;
        if (filter.NameGroup is { } group)
        {
            if (
                group.Mode is not ("startsWith" or "contains")
                || group.Text.Trim().Length is < 1 or > 100
            )
            {
                throw new InvalidMaintenanceQuery("The assignee name group is invalid.");
            }
            ids = MaintenanceAssignees
                .Find(candidates, group.Text, group.Mode)
                .Select(person => person.Id)
                .ToArray();
        }
        else
        {
            var eligible = candidates.Select(person => person.Id).ToHashSet();
            ids = filter.PersonIds!.Distinct(StringComparer.Ordinal).ToArray();
            if (ids.Any(id => !eligible.Contains(id)))
            {
                throw new InvalidMaintenanceQuery("The requested assignee is unavailable.");
            }
        }
        if (ids.Length == 0)
        {
            throw new InvalidMaintenanceQuery("No eligible assignees match.");
        }
        return new(filter.Scope, ids.Order(StringComparer.Ordinal).ToArray());
    }

    private static string Camel<T>(T value)
        where T : struct, Enum => JsonNamingPolicy.CamelCase.ConvertName(value.ToString());

    private sealed record RawCriterion(string Operator, JsonElement Value, JsonElement Upper);

    internal static bool AllowsOperator(MaintenanceField field, string? operation) =>
        operation == "missing"
        || field.Kind switch
        {
            "text" => operation is "contains" or "equals",
            "choice" => operation == "equals",
            _ => operation is "equals" or "atLeast" or "atMost" or "between",
        };

    private sealed record Criterion(string Operator, IComparable? Value, IComparable? Upper)
    {
        internal static Criterion Parse(MaintenanceField field, RawCriterion filter)
        {
            if (
                filter.Operator == "missing"
                && filter.Value.ValueKind == JsonValueKind.Undefined
                && filter.Upper.ValueKind == JsonValueKind.Undefined
            )
            {
                return new("missing", null, null);
            }
            if (
                filter.Operator == "missing"
                || !AllowsOperator(field, filter.Operator)
                || (
                    filter.Operator != "between"
                    && filter.Upper.ValueKind != JsonValueKind.Undefined
                )
            )
            {
                throw new InvalidMaintenanceQuery("That filter operator is unavailable.");
            }

            var value = Read(field, filter.Value);
            var upper = filter.Operator == "between" ? Read(field, filter.Upper) : null;
            if (upper is not null && value.CompareTo(upper) > 0)
            {
                throw new InvalidMaintenanceQuery(
                    "The beginning of the range must be before the end."
                );
            }
            return new(filter.Operator, value, upper);
        }

        internal bool Matches(IComparable? actual)
        {
            if (Operator == "missing")
            {
                return actual is null;
            }
            if (actual is null)
            {
                return false;
            }
            var compared =
                actual is string a && Value is string b
                    ? StringComparer.OrdinalIgnoreCase.Compare(a, b)
                    : actual.CompareTo(Value);
            return Operator switch
            {
                "contains" => ((string)actual).Contains(
                    (string)Value!,
                    StringComparison.OrdinalIgnoreCase
                ),
                "atLeast" => compared >= 0,
                "atMost" => compared <= 0,
                "between" => compared >= 0 && actual.CompareTo(Upper) <= 0,
                _ => compared == 0,
            };
        }

        private static IComparable Read(MaintenanceField field, JsonElement value) =>
            field.Kind switch
            {
                "number"
                    when value.ValueKind == JsonValueKind.Number
                        && value.TryGetInt32(out var number)
                        && number >= 0 => number,
                "date"
                    when value.ValueKind == JsonValueKind.String
                        && DateOnly.TryParseExact(
                            value.GetString(),
                            "yyyy-MM-dd",
                            CultureInfo.InvariantCulture,
                            DateTimeStyles.None,
                            out var date
                        ) => date,
                "choice"
                    when value.ValueKind == JsonValueKind.String
                        && field.Values!.Contains(value.GetString()) => value.GetString()!,
                "text"
                    when value.ValueKind == JsonValueKind.String
                        && value.GetString() is { Length: > 0 and <= 100 } text
                        && text.Trim().Length > 0 => text.Trim(),
                _ => throw new InvalidMaintenanceQuery("That filter value is invalid."),
            };
    }

    private sealed class FieldComparer(bool descending) : IComparer<IComparable?>
    {
        public int Compare(IComparable? x, IComparable? y)
        {
            if (x is null)
            {
                return y is null ? 0 : 1;
            }
            if (y is null)
            {
                return -1;
            }
            if (descending)
            {
                (x, y) = (y, x);
            }
            return x is string a && y is string b
                ? StringComparer.OrdinalIgnoreCase.Compare(a, b)
                : x.CompareTo(y);
        }
    }
}
