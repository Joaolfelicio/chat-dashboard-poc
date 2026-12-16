using System.Diagnostics;
using System.Globalization;
using DashboardPort.Features.Assistant.Interpret;
using DashboardPort.Features.Assistant.Interpret.Structured;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Maintenance;

internal static class MaintenanceInterpretEndpoint
{
    internal static async Task<IResult> Handle(
        HttpContext context,
        MaintenanceInterpretRequest input,
        MaintenanceAccess? access,
        StructuredClient? structured
    )
    {
        if (
            string.IsNullOrWhiteSpace(input.Message)
            || input.Message.Length > 1500
            || input.Dashboard
                is not { TemplateId: MaintenanceQuery.Template, Page: > 0 and <= 10_000 } dashboard
            || dashboard.Filters.Count > MaintenanceFields.Definitions.Length + 1
            || input.RecentMessages is { Length: > 6 }
            || input.RecentMessages?.Any(turn =>
                turn is null || turn.Role is not ("user" or "assistant") || turn.Text.Length > 1500
            ) == true
            || input.PreviousJobIds is { Length: > 5 }
            || input.PreviousPartsAnswer is { Length: not 64 }
            || input.AssigneeQuestion is { PersonIds: not { Length: >= 2 and <= 5 } }
        )
        {
            return Invalid("The Fleet conversation state is invalid.");
        }
        if (
            access is null
            || await access.ViewAsync(dashboard.ShopId, context.RequestAborted) is not { } scope
        )
        {
            return Error(404, "not_found", "This shop is unavailable.");
        }
        try
        {
            if (MaintenanceQueue.Read(scope, access.Today, dashboard) is not { } current)
            {
                return Invalid("The Fleet conversation state is invalid.");
            }
            input = input with { Dashboard = dashboard with { Filters = current.Filters } };
        }
        catch (InvalidMaintenanceQuery exception)
        {
            return Invalid(exception.Message);
        }
        if (structured is null)
        {
            return Error(503, "provider_unavailable", "Fleet chat needs a configured model.");
        }

        context.Response.Headers.CacheControl = "no-store";
        context.Response.Headers["Assistant-Source"] = "structured_model";

        async Task<(
            StructuredPlanResult<MaintenancePlan> Result,
            MaintenanceProposal? Proposal,
            double ModelMs
        )> Complete()
        {
            var started = Stopwatch.GetTimestamp();
            var result = await structured.RequestPlanAsync(
                deployment =>
                    MaintenanceIntentContract.Request(deployment, input, access.Today, scope),
                MaintenanceIntentContract.DecodePlan,
                context.RequestAborted
            );
            var modelMs = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
            return (
                result,
                result.Plan is { } plan
                    ? MaintenanceInterpretation.Apply(plan, input, scope, access.Today)
                    : null,
                modelMs
            );
        }

        if (InterpretMessageEndpoint.AcceptsStream(context))
        {
            return new AssistantEventStream(async events =>
            {
                await events.SendAsync("phase", new { phase = "interpreting" });
                var (result, proposal, modelMs) = await Complete();
                if (result.Error is { } error)
                {
                    await events.SendAsync("error", error);
                    return;
                }
                if (proposal?.Message is { Length: > 0 } message)
                {
                    await events.SendAsync("text", new { text = message });
                }
                await events.SendAsync(
                    "result",
                    new
                    {
                        proposal,
                        source = "structured_model",
                        result.Usage,
                        modelMs,
                    }
                );
            });
        }

        var (completed, interpretation, elapsed) = await Complete();
        if (completed.Error is { } failure)
        {
            return Error(failure.Status, failure.Code, failure.Message);
        }
        if (completed.Usage is { } usage)
        {
            context.Response.Headers["Assistant-Input-Tokens"] = usage.InputTokens.ToString(
                CultureInfo.InvariantCulture
            );
            context.Response.Headers["Assistant-Output-Tokens"] = usage.OutputTokens.ToString(
                CultureInfo.InvariantCulture
            );
        }
        context.Response.Headers["Server-Timing"] =
            $"model;dur={elapsed.ToString("F3", CultureInfo.InvariantCulture)}";
        var config = context.RequestServices.GetRequiredService<IConfiguration>();
        if (
            config["APP_MODE"] is null or "local"
            && config["FLEET_EVAL_TRACE"] == "true"
            && interpretation is not null
            && completed.Plan is { } evalPlan
        )
        {
            interpretation = interpretation with
            {
                EvaluationPlan = new(
                    evalPlan.Target,
                    evalPlan.Steps.Select(step => step.Operation).ToArray()
                ),
            };
        }
        return Results.Ok(interpretation);
    }
}
