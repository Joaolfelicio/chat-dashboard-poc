using System.Text.Json;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Maintenance;

internal static class MaintenanceDetailsEndpoint
{
    internal static void Map(WebApplication app, MaintenanceAccess? access) =>
        app.MapGet(
            "/api/maintenance/shops/{shopId}/jobs/{jobId}",
            (HttpContext context, string shopId, string jobId) =>
                Read(context, shopId, jobId, access)
        );

    private static async Task<IResult> Read(
        HttpContext context,
        string shopId,
        string jobId,
        MaintenanceAccess? access
    )
    {
        context.Response.Headers.CacheControl = "no-store";
        if (
            access is null
            || await access.ViewAsync(shopId, context.RequestAborted) is not { } scope
            || scope.Jobs.FirstOrDefault(job => job.Id == jobId) is not { } job
        )
        {
            return Error(404, "not_found", "This job is unavailable.");
        }

        var condition = MaintenanceStatus.Describe(job, access.Today);
        var unfinished = job
            .ChecklistSteps.Where(step => step.WorkState != ChecklistState.Complete)
            .Select(step => (step.Id, step.Title))
            .Concat(
                job.PartsOrders.Where(order => order.OrderState != PartsOrderState.Fulfilled)
                    .Select(order => (order.Id, order.Title))
            )
            .ToDictionary(child => child.Id, child => child.Title, StringComparer.Ordinal);

        return Results.Ok(
            new
            {
                job.Id,
                job.BikeId,
                job.Title,
                condition.Status,
                condition.Overdue,
                job.DueDate,
                Assignee = Label(job.OwnerId),
                Blocker = condition.WaitingOn,
                condition.Summary,
                Checklist = job.ChecklistSteps.Select(step => new
                {
                    step.Id,
                    step.Title,
                    State = JsonNamingPolicy.CamelCase.ConvertName(step.WorkState.ToString()),
                    step.DueDate,
                    step.Required,
                    Assignee = Label(step.AssigneeId),
                    WaitingFor = step.WorkState == ChecklistState.Complete
                        ? []
                        : step
                            .PrerequisiteIds.Where(unfinished.ContainsKey)
                            .Select(id => unfinished[id])
                            .ToArray(),
                }),
                PartsOrders = job.PartsOrders.Select(order => new
                {
                    order.Id,
                    order.Title,
                    State = JsonNamingPolicy.CamelCase.ConvertName(order.OrderState.ToString()),
                    Priority = JsonNamingPolicy.CamelCase.ConvertName(order.Priority.ToString()),
                    order.DueDate,
                    order.Required,
                    order.Supplier,
                    Assignee = Label(order.AssigneeId),
                }),
            }
        );

        string? Label(string? id) =>
            id is null ? null : scope.People.GetValueOrDefault(id)?.DisplayName;
    }
}
