using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Maintenance;

internal static class MaintenanceAssigneesEndpoint
{
    internal static void Map(WebApplication app, MaintenanceAccess? access) =>
        app.Map(
            "/api/dashboard/assignees",
            (Delegate)(
                (HttpContext context) =>
                {
                    if (context.Request.Method != "QUERY")
                    {
                        context.Response.Headers.Allow = "QUERY";
                        return Task.FromResult(
                            Error(405, "method_not_allowed", "Use QUERY on this endpoint.")
                        );
                    }
                    return Read<AssigneeRequest>(context.Request, body =>
                        Resolve(context, body, access)
                    );
                }
            )
        );

    private static async Task<IResult> Resolve(
        HttpContext context,
        AssigneeRequest query,
        MaintenanceAccess? access
    )
    {
        if (
            query.TemplateId != MaintenanceQuery.Template
            || !MaintenanceAssignees.ValidScope(query.Scope)
            || query.MatchMode is not (null or "person" or "startsWith" or "contains")
            || query.Text?.Length > 100
            || query.Offset < 0
        )
        {
            return Invalid("The assignee search is invalid.");
        }
        if (
            access is null
            || await access.ViewAsync(query.ShopId, context.RequestAborted) is not { } scope
        )
        {
            return Error(404, "not_found", "This shop is unavailable.");
        }

        var options = MaintenanceAssignees.Candidates(scope, query.Scope);
        if (!string.IsNullOrWhiteSpace(query.Text))
        {
            options = MaintenanceAssignees.Find(options, query.Text, query.MatchMode ?? "person");
        }
        if (query.Offset > options.Length)
        {
            return Invalid("That assignee page is unavailable.");
        }

        const int size = 20;
        var people = options
            .Skip(query.Offset)
            .Take(size)
            .Select(person => new
            {
                personId = person.Id,
                person.DisplayName,
                person.TeamLabel,
            });
        context.Response.Headers.CacheControl = "no-store";
        return Results.Ok(
            new
            {
                people,
                total = options.Length,
                continuation = query.Offset + size < options.Length
                    ? (int?)(query.Offset + size)
                    : null,
            }
        );
    }

    private sealed record AssigneeRequest(
        string TemplateId,
        string ShopId,
        string Scope,
        string? Text = null,
        string? MatchMode = null,
        int Offset = 0
    );
}
