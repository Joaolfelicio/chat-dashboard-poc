using System.Text.Json;
using DashboardPort.Features.Maintenance;

internal static class MaintenanceReplay
{
    private sealed record ReplayInput(
        string ViewerId,
        MaintenanceInterpretRequest Request,
        JsonElement ModelPlan
    );

    internal static void Run()
    {
        var fixture = MaintenanceFixture.Load(
            Path.Combine(AppContext.BaseDirectory, "fleet-maintenance-v1.json")
        );
        while (Console.ReadLine() is { } line)
        {
            var input = JsonSerializer.Deserialize<ReplayInput>(line, JsonSerializerOptions.Web)
                ?? throw new JsonException("A synthetic case is required.");
            var scope = fixture.View(input.ViewerId, input.Request.Dashboard.ShopId);
            var result = scope is null
                ? new
                {
                    Proposal = new MaintenanceProposal("This shop is unavailable."),
                    Snapshot = (MaintenanceResult?)null,
                }
                : Replay(scope);
            Console.WriteLine(JsonSerializer.Serialize(result, JsonSerializerOptions.Web));

            object Replay(MaintenanceScope allowed)
            {
                var proposal = MaintenanceInterpretation.Apply(
                    MaintenanceIntentContract.DecodePlan(input.ModelPlan),
                    input.Request,
                    allowed,
                    fixture.AsOf
                );
                return new
                {
                    Proposal = proposal,
                    Snapshot = MaintenanceQueue.Read(
                        allowed,
                        fixture.AsOf,
                        proposal.Query ?? input.Request.Dashboard
                    ),
                };
            }
        }
    }
}
