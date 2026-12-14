namespace DashboardPort.Features.Maintenance;

// Carried by the active chat in memory. Resolve each choice again before using it.
internal sealed record MaintenanceAssigneeQuestion(string ShopId, string Scope, string[] PersonIds)
{
    internal MaintenancePerson[]? Resolve(MaintenanceScope scope)
    {
        if (
            ShopId != scope.Shop.Id
            || !MaintenanceAssignees.ValidScope(Scope)
            || PersonIds is not { Length: >= 2 and <= 5 }
            || PersonIds.Distinct(StringComparer.Ordinal).Count() != PersonIds.Length
        )
        {
            return null;
        }
        var allowed = MaintenanceAssignees
            .Candidates(scope, Scope)
            .ToDictionary(person => person.Id, StringComparer.Ordinal);
        return PersonIds.All(id => id is not null && allowed.ContainsKey(id))
            ? PersonIds.Select(id => allowed[id]).ToArray()
            : null;
    }
}
