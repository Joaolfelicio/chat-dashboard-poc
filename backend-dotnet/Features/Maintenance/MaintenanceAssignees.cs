namespace DashboardPort.Features.Maintenance;

internal static class MaintenanceAssignees
{
    internal static bool ValidScope(string scope) =>
        scope is "any" or "job" or "checklist" or "partsOrder";

    internal static IEnumerable<string> Assignments(ServiceJob job, string scope) =>
        (scope is "any" or "job" ? new[] { job.OwnerId } : [])
            .Concat(
                scope is "any" or "checklist"
                    ? job.ChecklistSteps.Select(step => step.AssigneeId)
                    : []
            )
            .Concat(
                scope is "any" or "partsOrder"
                    ? job.PartsOrders.Select(order => order.AssigneeId)
                    : []
            )
            .OfType<string>();

    internal static MaintenancePerson[] Candidates(
        MaintenanceScope scope,
        string fieldScope,
        string? team = null
    ) =>
        scope
            .Jobs.SelectMany(job => Assignments(job, fieldScope))
            .Distinct(StringComparer.Ordinal)
            .Select(id => scope.People[id])
            .Where(person =>
                team is null
                || StringComparer.OrdinalIgnoreCase.Equals(person.TeamLabel, team.Trim())
            )
            .OrderBy(person => person.DisplayName, StringComparer.OrdinalIgnoreCase)
            .ThenBy(person => person.Id, StringComparer.Ordinal)
            .ToArray();

    internal static MaintenancePerson[] Find(MaintenancePerson[] people, string text, string mode)
    {
        var term = text.Trim();
        return mode switch
        {
            "startsWith" => people
                .Where(person =>
                    person.DisplayName.StartsWith(term, StringComparison.OrdinalIgnoreCase)
                )
                .ToArray(),
            "contains" => people
                .Where(person =>
                    person.DisplayName.Contains(term, StringComparison.OrdinalIgnoreCase)
                )
                .ToArray(),
            "person" => FindPerson(people, term),
            _ => throw new ArgumentOutOfRangeException(nameof(mode)),
        };
    }

    private static MaintenancePerson[] FindPerson(MaintenancePerson[] people, string term)
    {
        var exact = people
            .Where(person => person.DisplayName.Equals(term, StringComparison.OrdinalIgnoreCase))
            .ToArray();
        return exact.Length > 0
            ? exact
            : people
                .Where(person =>
                    person.DisplayName.StartsWith(term, StringComparison.OrdinalIgnoreCase)
                    || person
                        .DisplayName.Split(' ', StringSplitOptions.RemoveEmptyEntries)
                        .Any(word => word.StartsWith(term, StringComparison.OrdinalIgnoreCase))
                )
                .ToArray();
    }
}

internal sealed record MaintenanceAssigneeFilter(
    string Scope,
    string[]? PersonIds = null,
    MaintenanceNameGroup? NameGroup = null
);

internal sealed record MaintenanceNameGroup(string Mode, string Text);
