using System.Net;
using System.Text.Json;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret;
using DashboardPort.Features.Assistant.Interpret.DashboardActions;
using DashboardPort.Features.Assistant.Interpret.Decision;
using DashboardPort.Features.Dashboard.Query;

if (args is ["--fleet-plan-stdio"])
{
    MaintenanceReplay.Run();
    return;
}

var input = new InterpretRequest
{
    Message = "electric bike",
    RecentMessages = [],
    Dashboard = new DashboardContext
    {
        Query = new DashboardQuery
        {
            TemplateId = "bike-share",
            Filters = new DashboardFilters(),
            Sort = "fixture",
            Page = 1,
        },
        TrendMode = "line",
        SelectedTripId = null,
    },
};
var action = new DashboardAction("set_filters")
{
    Patch = new Dictionary<string, object?> { ["bikeType"] = "e-bike" },
};
var proposed = Interpretation.Propose([action]);
var cases = new (
    string Description,
    string? Answer,
    HttpStatusCode Status,
    string? Choice,
    string? Error
)[]
{
    (
        "accept",
        """{"answers":{"interpretation":{"type":"choice","choice":"apply_proposal"}}}""",
        HttpStatusCode.OK,
        "apply_proposal",
        null
    ),
    (
        "abstain",
        """{"answers":{"interpretation":{"type":"choice","choice":"clarify"}}}""",
        HttpStatusCode.OK,
        "clarify",
        null
    ),
    (
        "decline",
        """{"answers":{"interpretation":{"type":"choice","choice":"unsupported"}}}""",
        HttpStatusCode.OK,
        "unsupported",
        null
    ),
    (
        "guess",
        """{"answers":{"interpretation":{"type":"choice","choice":"open_everything"}}}""",
        HttpStatusCode.OK,
        null,
        "invalid_provider_output"
    ),
    (
        "extra answer",
        """{"answers":{"interpretation":{"type":"choice","choice":"apply_proposal"},"extra":{}}}""",
        HttpStatusCode.OK,
        null,
        "invalid_provider_output"
    ),
    (
        "wrong type",
        """{"answers":{"interpretation":{"type":"boolean","choice":"apply_proposal"}}}""",
        HttpStatusCode.OK,
        null,
        "invalid_provider_output"
    ),
    (
        "duplicate choice",
        """{"answers":{"interpretation":{"type":"choice","choice":"clarify","choice":"apply_proposal"}}}""",
        HttpStatusCode.OK,
        null,
        "invalid_provider_output"
    ),
    (
        "missing question",
        """{"answers":{"unknown":{"type":"choice","choice":"apply_proposal"}}}""",
        HttpStatusCode.OK,
        null,
        "invalid_provider_output"
    ),
    ("malformed JSON", "{", HttpStatusCode.OK, null, "invalid_provider_output"),
    ("invalid root", "[]", HttpStatusCode.OK, null, "invalid_provider_output"),
    (
        "provider throttles",
        "not returned to the browser",
        HttpStatusCode.TooManyRequests,
        null,
        "provider_rate_limited"
    ),
};
foreach (var test in cases)
{
    using var transport = new ScriptedTransport(test.Answer!, test.Status);
    using var http = new HttpClient(transport);
    var provider = new DecisionClient(
        http,
        new Uri("https://dashboard.services.ai.azure.com/"),
        "decision",
        "test-token",
        1
    );
    var result = await provider.SelectAsync(input, proposed, CancellationToken.None);
    Require(result.Choice == test.Choice && result.Error?.Code == test.Error, test.Description);
    Require(transport.Calls == 1, "initial request reaches the provider");
    var limited = await provider.SelectAsync(input, proposed, CancellationToken.None);
    Require(
        limited.Error?.Code == "eval_call_limit" && transport.Calls == 1,
        "call budget is enforced before sending"
    );
}
foreach (
    var invalid in new[]
    {
        "http://dashboard.services.ai.azure.com/",
        "https://example.org/",
        "https://dashboard.services.ai.azure.com/path",
        "https://dashboard.services.ai.azure.com:444/",
        "https://dashboard.services.ai.azure.com/?a=b",
    }
)
{
    try
    {
        using var http = new HttpClient();
        _ = new DecisionClient(http, new Uri(invalid), "decision", "test-token", 1);
        throw new InvalidOperationException("Accepted an invalid Foundry destination");
    }
    catch (ArgumentException)
    {
        // Config must fail before a token can be sent.
    }
}
Console.WriteLine($"Passed {cases.Length} Decision response cases and five destination checks.");
await StructuredAssistantChecks.RunAsync(input);
await AssistantStreamChecks.RunAsync();
await AdoptionChecks.RunAsync(input, proposed);
await CosmosTripChecks.RunAsync();
PilotAccessChecks.Run();
MaintenanceFixtureChecks.Run();
MaintenanceStatusChecks.Run();
MaintenanceQueryChecks.Run();
MaintenanceAssigneeChecks.Run();
MaintenanceAssistantChecks.Run();
MaintenanceTelemetryChecks.Run();
await MaintenanceCosmosChecks.RunAsync();
Console.WriteLine("Passed maintenance fixture, access, priority, and queue checks.");

static void Require(bool value, string description)
{
    if (!value)
    {
        throw new InvalidOperationException(description);
    }
}

internal sealed class ScriptedTransport(string reply, HttpStatusCode status) : HttpMessageHandler
{
    internal int Calls { get; private set; }

    protected override async Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken
    )
    {
        Calls++;
        if (
            request.Method != HttpMethod.Post
            || request.RequestUri?.AbsoluteUri
                != "https://dashboard.services.ai.azure.com/providers/microsoft/v1/systemone"
            || request.Headers.Authorization?.Scheme != "Bearer"
            || request.Headers.Authorization?.Parameter != "test-token"
            || request.Content?.Headers.ContentLength is not > 0
        )
        {
            throw new InvalidOperationException("Unexpected Foundry request");
        }
        using var payload = JsonDocument.Parse(
            await request.Content!.ReadAsStringAsync(cancellationToken)
        );
        var root = payload.RootElement;
        var question = root.GetProperty("questions").GetProperty("interpretation");
        if (
            root.GetProperty("model").GetString() != "decision"
            || question.GetProperty("type").GetString() != "choice"
            || question.GetProperty("criteria").EnumerateObject().Count() != 3
        )
        {
            throw new InvalidOperationException("Unexpected Decision choice contract");
        }
        return new HttpResponseMessage(status) { Content = new StringContent(reply) };
    }
}
