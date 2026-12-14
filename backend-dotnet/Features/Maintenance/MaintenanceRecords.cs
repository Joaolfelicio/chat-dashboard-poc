namespace DashboardPort.Features.Maintenance;

internal sealed record MaintenanceShop(string Id, string DisplayName, string TimeZone);

internal sealed record MaintenancePerson(string Id, string DisplayName, string? TeamLabel);

internal sealed record ViewerProfile(
    string PersonId,
    string[] AllowedShopIds,
    Dictionary<string, string[]> VisibleJobIdsByShop
);

internal enum JobCompletion
{
    Open,
    Complete,
}

internal enum ChecklistState
{
    Pending,
    InProgress,
    Blocked,
    Complete,
}

internal enum PartsOrderState
{
    Pending,
    InProgress,
    Blocked,
    Fulfilled,
}

internal enum PartsPriority
{
    Low,
    Normal,
    High,
}

internal sealed record ServiceJob(
    string Id,
    string ShopId,
    string BikeId,
    string Title,
    string? OwnerId,
    DateOnly? DueDate,
    JobCompletion CompletionState,
    ChecklistStep[] ChecklistSteps,
    PartsOrder[] PartsOrders
);

internal sealed record ChecklistStep(
    string Id,
    string Title,
    string? AssigneeId,
    DateOnly? DueDate,
    ChecklistState WorkState,
    bool Required,
    string[] PrerequisiteIds
);

internal sealed record PartsOrder(
    string Id,
    string Title,
    string? AssigneeId,
    string? Supplier,
    DateOnly? DueDate,
    PartsOrderState OrderState,
    bool Required,
    PartsPriority Priority
);

internal sealed record MaintenanceScope(
    MaintenanceShop Shop,
    MaintenancePerson Viewer,
    IReadOnlyList<ServiceJob> Jobs,
    IReadOnlyDictionary<string, MaintenancePerson> People
);
