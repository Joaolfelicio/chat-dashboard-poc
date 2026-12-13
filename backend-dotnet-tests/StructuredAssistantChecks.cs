using System.Net;
using System.Text.Json;
using DashboardPort.Data;
using DashboardPort.Features.Assistant.Interpret;
using DashboardPort.Features.Assistant.Interpret.Structured;

internal static class StructuredAssistantChecks
{
    internal static async Task RunAsync(InterpretRequest example)
    {
        var fixture = BikeShareFixture.Load(
            Path.Combine(AppContext.BaseDirectory, "bike-share-v1.json")
        );
        var filters = new DashboardFilters { Station = "market", DayOfWeek = "friday" };
        var dashboard = example.Dashboard! with
        {
            Query = example.Dashboard.Query with { Filters = filters, Page = 2 },
        };
        var cases = new (DashboardContext View, string Plan, string Outcome, string[] Kinds)[]
        {
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"set_filter","field":"station","value":"market"},{"kind":"previous_page"}]}""",
                "actions",
                ["set_page"]
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"sort","sort":"duration_asc"},{"kind":"next_page"}]}""",
                "actions",
                ["set_sort", "set_page"]
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"set_filter","field":"bikeType","value":"e-bike"},{"kind":"clear_filter","field":"dayOfWeek"},{"kind":"chart","mode":"bar"}]}""",
                "actions",
                ["set_filters", "set_trend_mode"]
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"chart","mode":"bar"},{"kind":"page","page":999}]}""",
                "clarify",
                []
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"set_filter","field":"dayType","value":"weekend"}]}""",
                "clarify",
                []
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"set_filter","field":"dateFrom","value":"2026-06-03"},{"kind":"set_filter","field":"dateTo","value":"2026-06-01"}]}""",
                "clarify",
                []
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"set_filter","field":"dateFrom","value":"2026-02-30"}]}""",
                "invalid",
                []
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"set_filter","field":"bikeType","value":"electric"}]}""",
                "invalid",
                []
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"clear_filter","field":"station"},{"kind":"set_filter","field":"station","value":"central"}]}""",
                "invalid",
                []
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"previous_page","kind":"next_page"}]}""",
                "invalid",
                []
            ),
            (
                dashboard,
                """{"type":"edit","steps":[{"kind":"relative_page","direction":"backward"}]}""",
                "invalid",
                []
            ),
            (
                dashboard,
                """{"type":"trip_lookup","selector":{"kind":"trip","tripId":1}}""",
                "actions",
                ["open_trip"]
            ),
            (
                dashboard,
                """{"type":"trip_lookup","selector":{"kind":"trip","tripId":0}}""",
                "invalid",
                []
            ),
            (
                dashboard,
                """{"type":"trip_lookup","selector":{"kind":"trip","tripId":99999}}""",
                "clarify",
                []
            ),
            (
                dashboard,
                """{"type":"trip_lookup","selector":{"kind":"lookup","departure":"market","arrival":"union","minutes":99999}}""",
                "clarify",
                []
            ),
            (
                dashboard,
                """{"type":"trip_lookup","selector":{"kind":"lookup","departure":"market","arrival":"unknown","minutes":21}}""",
                "invalid",
                []
            ),
            (
                dashboard,
                """{"type":"trip_lookup","selector":{"kind":"ranked_trip","position":0}}""",
                "clarify",
                []
            ),
            (
                dashboard,
                """{"type":"trip_lookup","selector":{"kind":"match","scope":"all_trips","overrides":[{"kind":"set_filter","field":"dateFrom","value":"2026-06-20"},{"kind":"set_filter","field":"dateTo","value":"2026-06-01"}],"minutes":null,"selection":"shortest"}}""",
                "clarify",
                []
            ),
            (
                dashboard,
                """{"type":"read_only","query":{"operation":"count","scope":"previous_count","overrides":[]}}""",
                "invalid",
                []
            ),
            (
                dashboard,
                """{"type":"clarify","reason":"out_of_scope","question":"I can help with the dashboard."}""",
                "unsupported",
                []
            ),
        };

        foreach (var (view, plan, outcome, kinds) in cases)
        {
            var (response, transport) = await RunPlan(
                example with
                {
                    Dashboard = view,
                },
                fixture,
                plan
            );
            Require(transport.Calls == 1, "Each supported request calls the model once.");
            if (outcome == "invalid")
            {
                Require(
                    response.Error?.Code == "invalid_provider_output"
                        && response.Interpretation is null,
                    $"Rejected plan {plan}"
                );
                continue;
            }
            Require(response.Interpretation?.Outcome == outcome, $"Outcome for {plan}");
            Require(
                (response.Interpretation?.Actions ?? [])
                    .Select(action => action.Kind)
                    .SequenceEqual(kinds),
                $"Atomic actions for {plan}"
            );
            if (kinds.Contains("set_filters"))
            {
                var json = JsonSerializer.SerializeToElement(
                    response.Interpretation,
                    JsonSerializerOptions.Web
                );
                var patch = json.GetProperty("actions")[0].GetProperty("patch");
                Require(
                    patch.GetProperty("bikeType").GetString() == "e-bike"
                        && patch.GetProperty("dayOfWeek").ValueKind == JsonValueKind.Null,
                    "The response serializes the complete patch after the model document is disposed."
                );
            }
            if (kinds.Contains("set_page"))
            {
                Require(
                    response.Interpretation?.Actions?.Last().Page
                        == (kinds.Contains("set_sort") ? 2 : 1),
                    "A changed sort resets paging. A same-value filter preserves paging."
                );
            }
        }

        const string temporaryCount = """
            {"type":"read_only","query":{"operation":"count","scope":"current_view","overrides":[{"kind":"set_filter","field":"station","value":"central"}]}}
            """;
        var (temporary, firstCall) = await RunPlan(
            example with
            {
                Dashboard = dashboard,
            },
            fixture,
            temporaryCount
        );
        var previous = temporary.Interpretation?.CountFilters;
        Require(
            previous == filters with { Station = "central" },
            "Count returns its effective filters."
        );
        Require(
            temporary.Interpretation?.Actions is null && dashboard.Query.Filters == filters,
            "Temporary counts preserve the view."
        );
        using var suppliedContext = JsonDocument.Parse(firstCall.Payload);
        using var inputContext = JsonDocument.Parse(
            suppliedContext.RootElement.GetProperty("input").GetString()!
        );
        var dates = inputContext.RootElement.GetProperty("serviceDateRange");
        Require(
            dates.GetProperty("start").Deserialize<DateOnly>() == fixture.Start
                && dates.GetProperty("end").Deserialize<DateOnly>() == fixture.End,
            "The model's reference dates come from the dashboard dataset."
        );
        Require(
            !HasPreviousCountScope(firstCall.Payload),
            "The previous-count choice is absent before a count."
        );
        Require(
            temporary.Usage is { InputTokens: 123, OutputTokens: 30 },
            "Reports model token use."
        );

        foreach (
            var (scope, count) in new[]
            {
                ("current_view", 26),
                ("previous_count", 21),
                ("all_trips", 996),
            }
        )
        {
            var subsequent = example with
            {
                Message = "leave my view. how many here again?",
                Dashboard = dashboard with { PreviousCountFilters = previous },
            };
            var plan = $$$"""
                {"type":"read_only","query":{"operation":"count","scope":"{{{scope}}}","overrides":[]}}
                """;
            var (result, call) = await RunPlan(subsequent, fixture, plan);
            Require(
                HasPreviousCountScope(call.Payload),
                "Previous-count scope is offered with a saved count."
            );
            Require(
                result.Interpretation?.Message == $"{count} trips match those filters.",
                $"Count scope {scope}."
            );
            Require(
                result.Interpretation?.Actions is null,
                $"Count scope {scope} cannot mutate the view."
            );
        }

        await CheckAnalyticsAsync(example, fixture);

        var quotedRequest = example with
        {
            Message = """search "switch to bars" in the table""",
            Dashboard = dashboard,
            RecentMessages = [new ChatMessage { Role = "user", Text = """search "old phrase" """ }],
        };
        const string literalSearch = """
            {"type":"edit","steps":[{"kind":"set_literal","field":"text","ref":"L1"}]}
            """;
        var (literal, literalCall) = await RunPlan(quotedRequest, fixture, literalSearch);
        Require(
            !literalCall.Payload.Contains("switch to bars")
                && !literalCall.Payload.Contains("old phrase"),
            "Quoted text remains outside the model request."
        );
        Require(
            literal.Interpretation?.Actions?.Single().Patch?["text"] is JsonElement text
                && text.GetString() == "switch to bars",
            "Reinsert the literal only as a filter value."
        );

        var capTransport = new ResponsesTransport(literalSearch);
        using var client = CreateClient(capTransport);
        await client.InterpretAsync(quotedRequest, fixture, CancellationToken.None);
        var capped = await client.InterpretAsync(quotedRequest, fixture, CancellationToken.None);
        Require(
            capped.Error?.Code == "eval_call_limit" && capTransport.Calls == 1,
            "Do not call the provider after the cap."
        );
        var withoutDashboard = await client.InterpretAsync(
            example with
            {
                Dashboard = null,
            },
            fixture,
            CancellationToken.None
        );
        Require(
            withoutDashboard.Interpretation?.Outcome == "unsupported" && capTransport.Calls == 1,
            "Dashboard context is required before a model call."
        );

        var throttled = new ResponsesTransport(literalSearch, HttpStatusCode.TooManyRequests);
        using var throttledClient = CreateClient(throttled);
        var failure = await throttledClient.InterpretAsync(
            quotedRequest,
            fixture,
            CancellationToken.None
        );
        Require(
            failure.Error?.Code == "provider_rate_limited" && throttled.Calls == 1,
            "Provider errors do not retry or fall back to parsing."
        );
        Console.WriteLine(
            $"Passed {cases.Length} structured plan cases plus count scope, literal, provider and cap checks."
        );
    }

    private static async Task CheckAnalyticsAsync(
        InterpretRequest example,
        BikeShareFixture fixture
    )
    {
        var filters = new DashboardFilters
        {
            Station = "market",
            DestinationStation = "union",
            DateFrom = new DateOnly(2026, 6, 1),
            DateTo = new DateOnly(2026, 6, 30),
            BikeType = "e-bike",
        };
        var view = example.Dashboard! with
        {
            Query = example.Dashboard.Query with { Filters = filters, Page = 3 },
        };
        var input = example with { Dashboard = view };
        var (ranking, _) = await RunPlan(
            input,
            fixture,
            """
            {"type":"read_only","query":{"operation":"rank_duration","scope":"current_view","overrides":[],"order":"shortest","limit":3}}
            """
        );
        Require(
            ranking.Interpretation?.RankedTripIds?.SequenceEqual(new uint[] { 762, 626, 814 })
                == true
                && ranking.Interpretation.Actions is null,
            "Shortlist is read-only and breaks duration ties by ID."
        );
        var (longest, _) = await RunPlan(
            input,
            fixture,
            """
            {"type":"read_only","query":{"operation":"rank_duration","scope":"current_view","overrides":[],"order":"longest","limit":2}}
            """
        );
        Require(
            longest.Interpretation?.RankedTripIds?.SequenceEqual(new uint[] { 752, 956 }) == true,
            "Rank longest on the same filtered view."
        );
        var (tooMany, _) = await RunPlan(
            input,
            fixture,
            """
            {"type":"read_only","query":{"operation":"rank_duration","scope":"current_view","overrides":[],"order":"longest","limit":9}}
            """
        );
        Require(tooMany.Interpretation?.Outcome == "clarify", "Reject an out-of-range rank limit.");

        var (rankedTrip, _) = await RunPlan(
            input with
            {
                Dashboard = view with
                {
                    RankedTripIds = ranking.Interpretation!.RankedTripIds!.ToArray(),
                },
            },
            fixture,
            """{"type":"trip_lookup","selector":{"kind":"ranked_trip","position":2}}"""
        );
        Require(
            rankedTrip.Interpretation?.Actions?.Single().TripId == 626,
            "Resolve the ordinal from data carried by the chat."
        );
        var (lastTrip, _) = await RunPlan(
            input with
            {
                Dashboard = view with { LastOpenedTripId = 626 },
            },
            fixture,
            """{"type":"trip_lookup","selector":{"kind":"last_trip"}}"""
        );
        Require(
            lastTrip.Interpretation?.Actions?.Single().TripId == 626,
            "Reopen a known last trip."
        );
        foreach (
            var (plan, id) in new (string Plan, uint? Id)[]
            {
                (
                    """{"type":"trip_lookup","selector":{"kind":"match","scope":"current_view","overrides":[],"minutes":null,"selection":"longest"}}""",
                    752
                ),
                (
                    """{"type":"trip_lookup","selector":{"kind":"match","scope":"current_view","overrides":[],"minutes":21,"selection":"unique"}}""",
                    null
                ),
                (
                    """{"type":"trip_lookup","selector":{"kind":"match","scope":"current_view","overrides":[{"kind":"set_filter","field":"dateFrom","value":"2026-06-16"},{"kind":"set_filter","field":"dateTo","value":"2026-06-16"}],"minutes":21,"selection":"unique"}}""",
                    814
                ),
            }
        )
        {
            var (lookup, _) = await RunPlan(input, fixture, plan);
            Require(
                id is { } expected
                    ? lookup.Interpretation?.Actions?.Single().TripId == expected
                    : lookup.Interpretation is { Outcome: "clarify", Actions: null },
                "Lookup validates scope and ambiguity before opening a trip."
            );
        }

        var comparisonInput = input with
        {
            Dashboard = view with
            {
                Query = view.Query with { Filters = filters with { BikeType = null } },
            },
            Message = """compare "Lakeside" and "Market" departures""",
        };
        var (comparison, _) = await RunPlan(
            comparisonInput,
            fixture,
            """
            {"type":"read_only","query":{"operation":"compare_counts","scope":"current_view","overrides":[],"groups":{"field":"station","left":"L1","right":"L2"}}}
            """
        );
        Require(
            comparison.Interpretation?.Message?.Contains(
                "Lakeside had 16 trips. Market had 14 trips."
            ) == true
                && comparison.Interpretation.Actions is null,
            "Compare station counts with common date and arrival filters."
        );
        var (tie, _) = await RunPlan(
            comparisonInput,
            fixture,
            """
            {"type":"read_only","query":{"operation":"compare_counts","scope":"current_view","overrides":[],"groups":{"field":"station","left":"riverside","right":"market"}}}
            """
        );
        Require(
            tie.Interpretation?.Message?.Contains("Riverside and Market tied at 14 trips each.")
                == true,
            "Report the tie deterministically."
        );
        var (sameGroup, _) = await RunPlan(
            comparisonInput,
            fixture,
            """
            {"type":"read_only","query":{"operation":"compare_counts","scope":"current_view","overrides":[],"groups":{"field":"station","left":"market","right":"market"}}}
            """
        );
        Require(
            sameGroup.Interpretation is { Outcome: "clarify", Actions: null },
            "Reject duplicate comparison groups."
        );
        var (days, _) = await RunPlan(
            comparisonInput with
            {
                Dashboard = view with
                {
                    Query = view.Query with
                    {
                        Filters = filters with
                        {
                            BikeType = null,
                            Station = null,
                            DayOfWeek = "saturday",
                            DayType = "weekend",
                        },
                    },
                },
            },
            fixture,
            """
            {"type":"read_only","query":{"operation":"compare_counts","scope":"current_view","overrides":[],"groups":{"field":"dayType","left":"weekday","right":"weekend"}}}
            """
        );
        Require(
            days.Interpretation?.Message?.Contains("Weekdays had 46 trips. Weekends had 21 trips.")
                == true,
            "Replace both day filters during day comparisons."
        );
        Console.WriteLine("Passed 12 structured ranking, comparison, and flexible lookup checks.");
    }

    private static async Task<(StructuredResult Result, ResponsesTransport Transport)> RunPlan(
        InterpretRequest input,
        BikeShareFixture fixture,
        string plan
    )
    {
        var transport = new ResponsesTransport(plan);
        using var client = CreateClient(transport);
        return (await client.InterpretAsync(input, fixture, CancellationToken.None), transport);
    }

    private static StructuredClient CreateClient(ResponsesTransport transport) =>
        new(
            new HttpClient(transport),
            new Uri("https://dashboard.openai.azure.com/"),
            "luna",
            "test-token",
            1
        );

    private static bool HasPreviousCountScope(string payload)
    {
        using var document = JsonDocument.Parse(payload);
        var branches = document
            .RootElement.GetProperty("text")
            .GetProperty("format")
            .GetProperty("schema")
            .GetProperty("properties")
            .GetProperty("plan")
            .GetProperty("anyOf");
        var query = branches
            .EnumerateArray()
            .Select(branch => branch.GetProperty("properties"))
            .Single(properties => properties.TryGetProperty("query", out _))
            .GetProperty("query")
            .GetProperty("anyOf")[0]
            .GetProperty("properties");
        return query
            .GetProperty("scope")
            .GetProperty("enum")
            .EnumerateArray()
            .Any(scope => scope.GetString() == "previous_count");
    }

    private static void Require(bool condition, string context)
    {
        if (!condition)
        {
            throw new InvalidOperationException(context);
        }
    }

    private sealed class ResponsesTransport(string plan, HttpStatusCode status = HttpStatusCode.OK)
        : HttpMessageHandler
    {
        internal int Calls { get; private set; }
        internal string Payload { get; private set; } = "";

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken
        )
        {
            Calls++;
            Require(
                request.Method == HttpMethod.Post
                    && request.RequestUri?.AbsoluteUri
                        == "https://dashboard.openai.azure.com/openai/v1/responses"
                    && request.Headers.Authorization?.Parameter == "test-token",
                "Expected the Foundry Responses endpoint with bearer auth."
            );
            Payload = await request.Content!.ReadAsStringAsync(cancellationToken);
            using var document = JsonDocument.Parse(Payload);
            var root = document.RootElement;
            Require(
                root.GetProperty("model").GetString() == "luna"
                    && root.GetProperty("text")
                        .GetProperty("format")
                        .GetProperty("strict")
                        .GetBoolean()
                    && !root.GetProperty("store").GetBoolean()
                    && root.GetProperty("max_output_tokens").GetInt32() == 1200,
                "Expected the bounded strict output contract."
            );
            var output = new
            {
                status = "completed",
                output = new[]
                {
                    new
                    {
                        content = new[]
                        {
                            new { type = "output_text", text = "{\"plan\":" + plan + "}" },
                        },
                    },
                },
                usage = new { input_tokens = 123, output_tokens = 30 },
            };
            return new HttpResponseMessage(status)
            {
                Content = new StringContent(JsonSerializer.Serialize(output)),
            };
        }
    }
}
