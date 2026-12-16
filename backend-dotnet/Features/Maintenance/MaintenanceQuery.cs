using System.Text.Json;

namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceQuery
{
    internal const string Template = "fleet-maintenance";

    public required string TemplateId { get; init; }
    public required string ShopId { get; init; }
    public required Dictionary<string, JsonElement> Filters { get; init; }
    public MaintenanceSort? Sort { get; init; }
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
    MaintenanceAction? Action,
    bool BlockedByParts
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
    int PageCount,
    Dictionary<string, JsonElement> Filters,
    MaintenanceSort? Sort,
    MaintenanceField[] Fields
)
{
    public MaintenanceShop[]? AvailableShops { get; init; }
}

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

    internal static MaintenanceResult? Read(MaintenanceScope scope, DateOnly today, int page) =>
        Read(
            scope,
            today,
            new MaintenanceQuery
            {
                TemplateId = MaintenanceQuery.Template,
                ShopId = scope.Shop.Id,
                Filters = [],
                Page = page,
            }
        );

    internal static MaintenanceResult? Read(
        MaintenanceScope scope,
        DateOnly today,
        MaintenanceQuery query,
        bool includeAllRows = false
    )
    {
        var fields = new MaintenanceFields(scope, query);
        var page = query.Page;
        var all = scope
            .Jobs.Select(job =>
            {
                var condition = MaintenanceStatus.Describe(job, today);
                var assignee = job.OwnerId is { } id ? scope.People[id].DisplayName : null;
                var row = new MaintenanceRow(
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
                    MaintenanceStatus.FirstAction(job, condition, scope.Viewer.Id, today),
                    condition.BlockedByParts
                );
                return (Job: job, Row: row);
            })
            .ToArray();
        var matched = all.Where(entry => fields.Matches(entry.Job, entry.Row)).ToArray();
        var pageCount = Math.Max(1, (matched.Length + PageSize - 1) / PageSize);
        if (page < 1 || page > pageCount)
        {
            return null;
        }

        var counts = Statuses.ToDictionary(
            status => status,
            status =>
                all.Count(entry =>
                    entry.Row.Status == status
                    && fields.Matches(entry.Job, entry.Row, skipStatus: true)
                )
        );
        var ordered = fields.Order(matched, row =>
            row.Overdue ? 0 : Array.IndexOf(Statuses, row.Status)
        );
        var priorityEntries = matched.Where(entry => entry.Row.Action is not null);
        var priorities = query.Sort is null
            ? priorityEntries
                .OrderBy(entry => entry.Row.Action!.Deadline ?? DateOnly.MaxValue)
                .ThenByDescending(entry => entry.Row.Action!.Priority)
                .ThenBy(entry => entry.Row.Id, StringComparer.Ordinal)
            : fields.Order(priorityEntries, _ => 0);
        return new(
            scope.Shop.Id,
            scope.Shop.DisplayName,
            scope.Viewer.DisplayName,
            counts,
            priorities.Take(5).Select(entry => entry.Row).ToArray(),
            (includeAllRows ? ordered : ordered.Skip((page - 1) * PageSize).Take(PageSize))
                .Select(entry => entry.Row)
                .ToArray(),
            matched.Length,
            page,
            pageCount,
            fields.Canonical,
            query.Sort,
            MaintenanceFields.Definitions
        );
    }
}
