using System.Text.Json;

namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceQuery
{
    internal const string Template = "fleet-maintenance";

    public required string TemplateId { get; init; }
    public required string ShopId { get; init; }
    public required Dictionary<string, JsonElement> Filters { get; init; }
    public required int Page { get; init; }
}

internal sealed record MaintenanceRow(
    string Id,
    string BikeId,
    string Title,
    string Status,
    bool Overdue,
    DateOnly? DueDate,
    string? Assignee,
    string? WaitingOn,
    int ChecklistComplete,
    int ChecklistTotal,
    int PartsFulfilled,
    int PartsTotal,
    MaintenanceAction? Action
);

internal sealed record MaintenanceResult(
    string ShopId,
    string ShopName,
    string ViewerName,
    IReadOnlyDictionary<string, int> Counts,
    MaintenanceRow[] Priorities,
    MaintenanceRow[] Rows,
    int Total,
    int Page,
    int PageCount
);

internal static class MaintenanceQueue
{
    private const int PageSize = 10;

    private static readonly string[] Statuses =
    [
        "overdue",
        "blocked",
        "atRisk",
        "dueSoon",
        "onTrack",
        "complete",
    ];

    internal static MaintenanceResult? Read(MaintenanceScope scope, DateOnly today, int page)
    {
        var all = scope
            .Jobs.Select(job =>
            {
                var condition = MaintenanceStatus.Describe(job, today);
                var assignee = job.OwnerId is { } id ? scope.People[id].DisplayName : null;
                return new MaintenanceRow(
                    job.Id,
                    job.BikeId,
                    job.Title,
                    condition.Status,
                    condition.Overdue,
                    job.DueDate,
                    assignee,
                    condition.WaitingOn,
                    job.ChecklistSteps.Count(step => step.WorkState == ChecklistState.Complete),
                    job.ChecklistSteps.Length,
                    job.PartsOrders.Count(order => order.OrderState == PartsOrderState.Fulfilled),
                    job.PartsOrders.Length,
                    MaintenanceStatus.FirstAction(job, condition, scope.Viewer.Id, today)
                );
            })
            .ToArray();
        var pageCount = Math.Max(1, (all.Length + PageSize - 1) / PageSize);
        if (page < 1 || page > pageCount)
        {
            return null;
        }

        var counts = Statuses.ToDictionary(
            status => status,
            status => all.Count(row => row.Status == status)
        );
        var ordered = all.OrderBy(row => row.Overdue ? 0 : Array.IndexOf(Statuses, row.Status))
            .ThenBy(row => row.DueDate ?? DateOnly.MaxValue)
            .ThenBy(row => row.Id, StringComparer.Ordinal);
        var priorities = all.Where(row => row.Action is not null)
            .OrderBy(row => row.Action!.Deadline ?? DateOnly.MaxValue)
            .ThenByDescending(row => row.Action!.Priority)
            .ThenBy(row => row.Id, StringComparer.Ordinal)
            .Take(5)
            .ToArray();
        return new(
            scope.Shop.Id,
            scope.Shop.DisplayName,
            scope.Viewer.DisplayName,
            counts,
            priorities,
            ordered.Skip((page - 1) * PageSize).Take(PageSize).ToArray(),
            all.Length,
            page,
            pageCount
        );
    }
}
