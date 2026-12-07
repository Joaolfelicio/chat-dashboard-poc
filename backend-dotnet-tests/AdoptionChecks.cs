using System.Net;
using System.Text.Json;
using DashboardPort.Features.Analytics.RecordInteraction;
using DashboardPort.Features.Assistant.Interpret;
using DashboardPort.Features.Assistant.Interpret.Decision;
using DashboardPort.Infrastructure;
using Microsoft.AspNetCore.WebUtilities;

internal static class AdoptionChecks
{
    private const string CosmosResource = "https://cosmos.azure.com/";
    private const string FoundryResource = "https://cognitiveservices.azure.com/";
    private const string Pilot = "test-pilot";
    private static readonly Guid ClientId = Guid.NewGuid();

    internal static async Task RunAsync(InterpretRequest input, Interpretation proposed)
    {
        var clock = new TestClock();
        var identityCalls = new List<string>();
        var identityAvailable = true;
        using var identity = new ContainerAppIdentity(
            new HttpClient(
                new FakeTransport(
                    (request, _) =>
                    {
                        var query = QueryHelpers.ParseQuery(request.RequestUri!.Query);
                        Check(
                            request.Method == HttpMethod.Get
                                && request.RequestUri.AbsolutePath == "/msi/token"
                                && request.Headers.GetValues("X-IDENTITY-HEADER").Single()
                                    == "test-header"
                                && query["api-version"] == "2019-08-01"
                                && query["client_id"] == ClientId.ToString("D"),
                            "managed identity request configuration"
                        );
                        var resource = query["resource"].ToString();
                        identityCalls.Add(resource);
                        return Task.FromResult(
                            identityAvailable
                                ? Reply(
                                    HttpStatusCode.OK,
                                    JsonSerializer.Serialize(
                                        new
                                        {
                                            access_token = resource == CosmosResource
                                                ? "test-cosmos-token"
                                                : "test-foundry-token",
                                            expires_on = (
                                                clock.GetUtcNow().ToUnixTimeSeconds() + 90
                                            ).ToString(),
                                        }
                                    )
                                )
                                : Reply(HttpStatusCode.ServiceUnavailable)
                        );
                    }
                )
            ),
            new Uri("http://localhost/msi/token"),
            "test-header",
            ClientId,
            clock
        );

        using var provider = new DecisionClient(
            new HttpClient(
                new FakeTransport(
                    (request, _) =>
                    {
                        Check(
                            request.Headers.Authorization?.Parameter == "test-foundry-token",
                            "managed Decision uses the Foundry token"
                        );
                        return Task.FromResult(
                            Reply(
                                HttpStatusCode.OK,
                                """{"answers":{"interpretation":{"type":"choice","choice":"apply_proposal"}}}"""
                            )
                        );
                    }
                )
            ),
            new Uri("https://dashboard.services.ai.azure.com/"),
            "decision",
            identity
        );
        var selected = await provider.SelectAsync(input, proposed, CancellationToken.None);
        Check(
            selected.Choice == "apply_proposal",
            "managed Decision executes and accepts a valid choice"
        );

        var @event = new AdoptionEvent
        {
            InteractionId = Guid.NewGuid(),
            SessionId = Guid.NewGuid(),
            OccurredAt = "2026-06-08T12:00:00.123456789Z",
            TemplateId = "bike-share",
            Source = "chat",
            ActionKinds = ["set_filters", "set_page"],
            FromSuggestion = true,
        };
        var id = @event.InteractionId.ToString("D");
        string? saved = null;
        var limitReplies = 1;
        var unavailable = false;
        var failRead = false;
        var requestCount = 0;
        using var cosmos = new CosmosDocuments(
            new HttpClient(
                new FakeTransport(
                    async (request, cancellation) =>
                    {
                        requestCount++;
                        Check(
                            request.RequestUri!.Host == "test.documents.azure.com"
                                && request
                                    .Headers.GetValues("x-ms-documentdb-partitionkey")
                                    .Single() == "[\"test-pilot\"]"
                                && request.Headers.GetValues("x-ms-version").Single()
                                    == "2018-12-31"
                                && request.Headers.Contains("x-ms-date")
                                && Uri.UnescapeDataString(
                                    request.Headers.GetValues("Authorization").Single()
                                ) == "type=aad&ver=1.0&sig=test-cosmos-token",
                            "Cosmos authorization and partition"
                        );
                        if (unavailable)
                        {
                            return Reply(HttpStatusCode.ServiceUnavailable);
                        }
                        if (request.Method == HttpMethod.Get)
                        {
                            Check(
                                request.RequestUri.AbsolutePath
                                    == $"/dbs/dashboard/colls/adoption/docs/{id}",
                                "point read"
                            );
                            return failRead
                                ? Reply(HttpStatusCode.NotFound)
                                : Reply(HttpStatusCode.OK, saved!);
                        }

                        Check(
                            request.Method == HttpMethod.Post
                                && request.RequestUri.AbsolutePath
                                    == "/dbs/dashboard/colls/adoption/docs"
                                && !request.Headers.Contains("x-ms-documentdb-is-upsert")
                                && request.Content?.Headers.ContentType?.MediaType
                                    == "application/json",
                            "create only"
                        );
                        if (limitReplies > 0)
                        {
                            limitReplies--;
                            var limited = Reply(HttpStatusCode.TooManyRequests);
                            limited.Headers.Add("x-ms-retry-after-ms", "25");
                            return limited;
                        }
                        if (saved is not null)
                        {
                            return Reply(HttpStatusCode.Conflict);
                        }
                        saved = await request.Content!.ReadAsStringAsync(cancellation);
                        using var document = JsonDocument.Parse(saved);
                        var root = document.RootElement;
                        Check(
                            root.EnumerateObject().Count() == 9
                                && root.GetProperty("id").GetString() == id
                                && root.GetProperty("pilotId").GetString() == Pilot
                                && root.GetProperty("occurredAt").GetString() == @event.OccurredAt
                                && root.GetProperty("fromSuggestion").GetBoolean(),
                            "report-compatible metadata only"
                        );
                        return Reply(HttpStatusCode.Created);
                    }
                )
            ),
            new Uri("https://test.documents.azure.com/"),
            identity,
            "dashboard"
        );
        var store = new CosmosAdoption(cosmos, Pilot);

        async Task<RecordOutcome> Record(AdoptionEvent value) =>
            await store.RecordAsync(value, CancellationToken.None);
        Check(
            await Record(@event) == RecordOutcome.Recorded && requestCount == 2,
            "create retries throttled write"
        );
        Check(
            await Record(@event) == RecordOutcome.Recorded && requestCount == 4,
            "matching replay"
        );
        Check(
            await Record(@event with { FromSuggestion = false }) == RecordOutcome.Conflict,
            "conflicting replay"
        );
        Check(
            await Record(@event with { OccurredAt = "2026-06-08T12:00:00.123456788Z" })
                == RecordOutcome.Conflict,
            "different sub-tick timestamps conflict"
        );
        failRead = true;
        Check(await Record(@event) == RecordOutcome.Unavailable, "missing winner is retryable");
        failRead = false;
        unavailable = true;
        Check(await Record(@event) == RecordOutcome.Unavailable, "Cosmos outage is retryable");
        unavailable = false;
        limitReplies = 6;
        var beforeLimit = requestCount;
        Check(
            await Record(@event) == RecordOutcome.Unavailable && requestCount == beforeLimit + 6,
            "persistent throttling is bounded"
        );

        Check(
            identityCalls.SequenceEqual([FoundryResource, CosmosResource]),
            "tokens cache separately"
        );
        clock.Advance(TimeSpan.FromSeconds(31));
        Check(await Record(@event) == RecordOutcome.Recorded, "cache refresh preserves writes");
        Check(
            identityCalls.SequenceEqual([FoundryResource, CosmosResource, CosmosResource]),
            "Cosmos token refreshed"
        );
        identityAvailable = false;
        var failedSelection = await provider.SelectAsync(input, proposed, CancellationToken.None);
        Check(
            failedSelection.Error?.Code == "provider_unauthenticated",
            "identity failure is retryable for Decision"
        );
        clock.Advance(TimeSpan.FromSeconds(30));
        var beforeIdentityFailure = requestCount;
        Check(
            await Record(@event) == RecordOutcome.Unavailable
                && requestCount == beforeIdentityFailure,
            "identity failure prevents a Cosmos request"
        );

        var memory = new MemoryAdoption();
        var first = Task.Run(() => memory.RecordAsync(@event, CancellationToken.None));
        var second = Task.Run(() =>
            memory.RecordAsync(@event with { FromSuggestion = false }, CancellationToken.None)
        );
        var concurrent = await Task.WhenAll(first, second);
        Check(
            concurrent.Count(outcome => outcome == RecordOutcome.Recorded) == 1
                && concurrent.Count(outcome => outcome == RecordOutcome.Conflict) == 1,
            "local concurrent writes pick one winner"
        );

        Console.WriteLine("Passed adoption and managed identity HTTP checks.");
    }

    private static HttpResponseMessage Reply(HttpStatusCode code, string body = "") =>
        new(code) { Content = new StringContent(body) };

    private static void Check(bool condition, string description)
    {
        if (!condition)
        {
            throw new InvalidOperationException(description);
        }
    }

    private sealed class FakeTransport(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> respond
    ) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken
        ) => respond(request, cancellationToken);
    }

    private sealed class TestClock : TimeProvider
    {
        private DateTimeOffset now = new(2026, 6, 8, 12, 0, 0, TimeSpan.Zero);

        public override DateTimeOffset GetUtcNow() => now;

        internal void Advance(TimeSpan time) => now += time;
    }
}
