namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceCondition(
    string Status,
    bool Overdue,
    string? WaitingOn,
    bool BlockedByParts = false
)
{
    internal string Summary =>
        Status switch
        {
            "complete" => "This job and its required steps and parts orders are complete.",
            "blocked" =>
                $"Waiting on {WaitingOn ?? "a dependency"}.{(Overdue ? " The job is overdue." : "")}",
            "overdue" => "The job is overdue.",
            "atRisk" when WaitingOn is not null =>
                $"The deadline is at risk while waiting on {WaitingOn}.",
            "atRisk" => "The deadline is at risk because required work is still open.",
            "dueSoon" => "The job is due soon.",
            _ => "The job is on track.",
        };
}

internal sealed record MaintenanceAction(string Title, DateOnly? Deadline, PartsPriority Priority);

internal static class MaintenanceStatus
{
    internal static DateOnly Today(MaintenanceShop shop, DateTimeOffset utc) =>
        DateOnly.FromDateTime(
            TimeZoneInfo
                .ConvertTime(utc, TimeZoneInfo.FindSystemTimeZoneById(shop.TimeZone))
                .DateTime
        );

    internal static MaintenanceCondition Describe(ServiceJob job, DateOnly today)
    {
        var ready = ReadyIds(job);
        var unfinishedSteps = job
            .ChecklistSteps.Where(step =>
                step.Required && step.WorkState != ChecklistState.Complete
            )
            .ToArray();
        var unfinishedOrders = job
            .PartsOrders.Where(order =>
                order.Required && order.OrderState != PartsOrderState.Fulfilled
            )
            .ToArray();
        var complete =
            job.CompletionState == JobCompletion.Complete
            && unfinishedSteps.Length == 0
            && unfinishedOrders.Length == 0;
        if (complete)
        {
            return new("complete", false, null);
        }

        var overdue = job.DueDate < today;
        var dueSoon = job.DueDate <= today.AddDays(2);
        var dependencyIds = unfinishedSteps.SelectMany(step => step.PrerequisiteIds).ToHashSet();
        var waitingParts = unfinishedOrders
            .Where(order => dependencyIds.Contains(order.Id))
            .ToArray();
        // An order being processed is progress on the order, not on the required work it prevents.
        var blocker = waitingParts.FirstOrDefault()?.Title
            ?? unfinishedSteps
                .FirstOrDefault(step => step.WorkState == ChecklistState.Blocked)
                ?.Title
            ?? unfinishedOrders
                .FirstOrDefault(order => order.OrderState == PartsOrderState.Blocked)
                ?.Title;
        if (blocker is not null && !unfinishedSteps.Any(step => ready.Contains(step.Id)))
        {
            return new("blocked", overdue, blocker, waitingParts.Length > 0);
        }
        if (overdue)
        {
            return new("overdue", true, blocker);
        }
        if (
            job.DueDate is { } dueDate
            && (
                unfinishedOrders.Any(order => dueSoon || order.DueDate > dueDate)
                || unfinishedSteps.Any(step =>
                    !ready.Contains(step.Id) && (dueSoon || step.DueDate > dueDate)
                )
            )
        )
        {
            return new("atRisk", false, blocker ?? unfinishedOrders.FirstOrDefault()?.Title);
        }
        return new(dueSoon ? "dueSoon" : "onTrack", false, blocker);
    }

    internal static MaintenanceAction? FirstAction(
        ServiceJob job,
        MaintenanceCondition condition,
        string viewerId,
        DateOnly today
    )
    {
        if (condition.Status == "complete")
        {
            return null;
        }
        var ready = ReadyIds(job);
        var urgentJob = condition.Status is "blocked" or "atRisk" or "overdue" or "dueSoon";
        var actions = new List<MaintenanceAction>();
        foreach (
            var step in job.ChecklistSteps.Where(step =>
                step.AssigneeId == viewerId && ready.Contains(step.Id)
            )
        )
        {
            if (step.DueDate <= today.AddDays(2) || (step.Required && urgentJob))
            {
                actions.Add(
                    new(step.Title, Deadline(step.DueDate, step.Required), PartsPriority.Normal)
                );
            }
        }
        foreach (
            var order in job.PartsOrders.Where(order =>
                order.AssigneeId == viewerId
                && order.OrderState is PartsOrderState.Pending or PartsOrderState.InProgress
            )
        )
        {
            if (order.DueDate <= today.AddDays(2) || (order.Required && urgentJob))
            {
                actions.Add(
                    new(order.Title, Deadline(order.DueDate, order.Required), order.Priority)
                );
            }
        }
        var childrenComplete =
            job.ChecklistSteps.All(step =>
                !step.Required || step.WorkState == ChecklistState.Complete
            )
            && job.PartsOrders.All(order =>
                !order.Required || order.OrderState == PartsOrderState.Fulfilled
            );
        if (job.OwnerId == viewerId && childrenComplete && urgentJob)
        {
            actions.Add(new(job.Title, job.DueDate, PartsPriority.Normal));
        }
        return actions
            .OrderBy(action => action.Deadline ?? DateOnly.MaxValue)
            .ThenByDescending(action => action.Priority)
            .FirstOrDefault();

        DateOnly? Deadline(DateOnly? own, bool required) =>
            required && job.DueDate is { } due && (own is null || due < own) ? due : own;
    }

    private static HashSet<string> ReadyIds(ServiceJob job)
    {
        var complete = job
            .ChecklistSteps.Where(step => step.WorkState == ChecklistState.Complete)
            .Select(step => step.Id)
            .Concat(
                job.PartsOrders.Where(order => order.OrderState == PartsOrderState.Fulfilled)
                    .Select(order => order.Id)
            )
            .ToHashSet();
        return job
            .ChecklistSteps.Where(step =>
                step.WorkState is ChecklistState.Pending or ChecklistState.InProgress
                && step.PrerequisiteIds.All(complete.Contains)
            )
            .Select(step => step.Id)
            .ToHashSet();
    }
}
