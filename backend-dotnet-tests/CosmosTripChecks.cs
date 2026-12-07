using System.Net;
using System.Text.Json;
using DashboardPort.Data;
using DashboardPort.Features.Dashboard.Query;
using DashboardPort.Infrastructure;

internal static class CosmosTripChecks
{
    internal static async Task RunAsync()
    {
        var fixture = BikeShareFixture.Load(
            Path.Combine(AppContext.BaseDirectory, "bike-share-v1.json")
        );
        var dateFrom = new DateOnly(2026, 6, 1);
        var dateTo = new DateOnly(2026, 6, 28);
        const string search = "x' OR true";
        var query = new DashboardQuery
        {
            TemplateId = "bike-share",
            Sort = "duration_desc",
            Page = 2,
            Filters = new DashboardFilters
            {
                DateFrom = dateFrom,
                DateTo = dateTo,
                Station = "downtown",
                DestinationStation = "union",
                DayType = "weekend",
                DayOfWeek = "sunday",
                BikeType = "e-bike",
                MinDurationMinutes = 12,
                Text = search,
            },
        };
        using var identity = new ContainerAppIdentity(
            new HttpClient(
                new FakeTransport(
                    (_, _) =>
                    {
                        var expiry = DateTimeOffset.UtcNow.AddMinutes(5).ToUnixTimeSeconds();
                        return Task.FromResult(
                            Reply(
                                HttpStatusCode.OK,
                                new { access_token = "trips-token", expires_on = expiry }
                            )
                        );
                    }
                )
            ),
            new Uri("http://localhost/msi/token"),
            "test-header",
            Guid.NewGuid(),
            TimeProvider.System
        );

        const string basePath = "/dbs/dashboard/colls/trips/docs";
        var sorted = fixture.Trips.OrderBy(trip => trip.Id).ToArray();
        var orderedPage = fixture
            .Trips.OrderByDescending(trip => trip.DurationMinutes)
            .ThenBy(trip => trip.Id)
            .Skip(8)
            .Take(8)
            .ToArray();
        var point = sorted.First();
        var snapshotBatches = 0;
        var incompleteSnapshot = true;
        var repeatToken = false;
        var paths = new List<string>();
        using var client = new CosmosDocuments(
            new HttpClient(
                new FakeTransport(
                    async (request, cancellation) =>
                    {
                        var path = request.RequestUri!.AbsolutePath;
                        paths.Add(path);
                        Check(
                            request.Headers.GetValues("x-ms-documentdb-partitionkey").Single()
                                == "[\"bike-share-v1\"]",
                            "read stays within the dataset partition"
                        );
                        Check(
                            Uri.UnescapeDataString(
                                request.Headers.GetValues("Authorization").Single()
                            ) == "type=aad&ver=1.0&sig=trips-token",
                            "read uses managed identity"
                        );

                        if (request.Method == HttpMethod.Get)
                        {
                            return path == $"{basePath}/{point.Id}"
                                ? Reply(
                                    HttpStatusCode.OK,
                                    new
                                    {
                                        Id = point.Id.ToString(),
                                        DatasetId = "bike-share-v1",
                                        TripId = point.Id,
                                        point.ServiceDate,
                                        point.OriginStationId,
                                        point.DestinationStationId,
                                        point.BikeType,
                                        point.DurationMinutes,
                                        point.DepartureTime,
                                        point.ArrivalTime,
                                        point.DistanceKm,
                                    }
                                )
                                : Reply(HttpStatusCode.NotFound, new { });
                        }
                        Check(
                            path == basePath
                                && request.Method == HttpMethod.Post
                                && request.Content?.Headers.ContentType?.MediaType
                                    == "application/query+json"
                                && request.Headers.GetValues("x-ms-documentdb-isquery").Single()
                                    == "True",
                            "Cosmos query REST contract"
                        );
                        using var body = JsonDocument.Parse(
                            await request.Content!.ReadAsByteArrayAsync(cancellation)
                        );
                        var sql = body.RootElement.GetProperty("query").GetString()!;
                        var parameters = body
                            .RootElement.GetProperty("parameters")
                            .EnumerateArray()
                            .ToDictionary(
                                parameter => parameter.GetProperty("name").GetString()!,
                                parameter => parameter.GetProperty("value")
                            );
                        var continuation = request.Headers.TryGetValues(
                            "x-ms-continuation",
                            out var values
                        )
                            ? values.Single()
                            : null;
                        Check(
                            parameters["@dataset"].GetString() == "bike-share-v1",
                            "dataset passed as a parameter"
                        );

                        if (parameters.ContainsKey("@from"))
                        {
                            Check(
                                sql.Contains("c.originDowntown = true")
                                    && sql.Contains("c.dayType = @day")
                                    && sql.Contains("ARRAY_CONTAINS(@serviceDays, c.serviceDate)")
                                    && sql.Contains("c.destinationStationId = @destination")
                                    && sql.Contains("c.durationMinutes >= @minimum")
                                    && sql.Contains("c.bikeType = @bike")
                                    && sql.Contains("CONTAINS(label, @text)")
                                    && !sql.Contains(search.ToLowerInvariant())
                                    && parameters["@text"].GetString() == search.ToLowerInvariant()
                                    && parameters["@from"].GetString() == "2026-06-01"
                                    && parameters["@to"].GetString() == "2026-06-28"
                                    && parameters["@destination"].GetString() == "union"
                                    && parameters["@bike"].GetString() == "e-bike"
                                    && parameters["@minimum"].GetUInt32() == 12,
                                "all filters parameterized, including free text"
                            );
                            Check(
                                parameters["@serviceDays"]
                                    .EnumerateArray()
                                    .All(date =>
                                        DateOnly.Parse(date.GetString()!).DayOfWeek
                                        == DayOfWeek.Sunday
                                    ),
                                "weekday uses seeded service dates"
                            );
                            if (!parameters.ContainsKey("@offset"))
                            {
                                Check(
                                    sql.EndsWith("ORDER BY c.durationMinutes DESC, c.tripId ASC"),
                                    "full result has stable tie order"
                                );
                                return Reply(
                                    HttpStatusCode.OK,
                                    new { Documents = orderedPage[..2] }
                                );
                            }

                            Check(
                                sql.EndsWith("c.tripId ASC OFFSET @offset LIMIT @limit")
                                    && parameters["@offset"].GetInt32() == 8
                                    && parameters["@limit"].GetInt32() == 8,
                                "page handled by Cosmos"
                            );
                            var page = Reply(
                                HttpStatusCode.OK,
                                new
                                {
                                    Documents = repeatToken ? []
                                    : continuation is null ? orderedPage[..4]
                                    : orderedPage[4..],
                                }
                            );
                            if (continuation is null || repeatToken)
                            {
                                page.Headers.Add("x-ms-continuation", "next");
                            }
                            return page;
                        }

                        snapshotBatches++;
                        var offset = continuation is null ? 0 : int.Parse(continuation);
                        var snapshotPage = Reply(
                            HttpStatusCode.OK,
                            new { Documents = sorted.Skip(offset).Take(100) }
                        );
                        if (!incompleteSnapshot && offset + 100 < sorted.Length)
                        {
                            snapshotPage.Headers.Add(
                                "x-ms-continuation",
                                (offset + 100).ToString()
                            );
                        }
                        return snapshotPage;
                    }
                )
            ),
            new Uri("https://test.documents.azure.com/"),
            identity,
            "dashboard"
        );
        using var trips = new CosmosTrips(client, fixture);
        var cancellation = CancellationToken.None;
        Check(
            (await trips.QueryAsync(query, pageOnly: true, cancellation)).SequenceEqual(
                orderedPage
            ),
            "table page follows continuations in order"
        );
        Check(
            (await trips.QueryAsync(query, pageOnly: false, cancellation)).SequenceEqual(
                orderedPage[..2]
            ),
            "full dashboard data path gets all matching records"
        );
        var beforeBounds = paths.Count;
        Check(
            (
                await trips.QueryAsync(
                    query with
                    {
                        Page = uint.MaxValue,
                    },
                    pageOnly: true,
                    cancellation
                )
            ).Length == 0
                && paths.Count == beforeBounds,
            "oversized page rejected before Cosmos"
        );
        Check(
            await trips.GetAsync(point.Id, cancellation) == point
                && await trips.GetAsync(99999, cancellation) is null,
            "point read and missing trip"
        );
        repeatToken = true;
        await RejectAsync(
            () => trips.QueryAsync(query, pageOnly: true, cancellation),
            "repeated continuation"
        );

        await RejectAsync(
            () => trips.AssistantDataAsync(cancellation),
            "partial assistant snapshot"
        );
        incompleteSnapshot = false;
        var snapshot = await trips.AssistantDataAsync(cancellation);
        var afterLoad = snapshotBatches;
        Check(
            snapshot.Trips.SequenceEqual(sorted)
                && afterLoad > 2
                && ReferenceEquals(snapshot, await trips.AssistantDataAsync(cancellation))
                && snapshotBatches == afterLoad,
            "assistant retries incomplete snapshot and caches a complete one"
        );

        Console.WriteLine("Passed Cosmos trip query, pagination, point-read, and snapshot checks.");
    }

    private static async Task RejectAsync(Func<Task> action, string message)
    {
        try
        {
            await action();
        }
        catch (TripStorageException)
        {
            return;
        }
        throw new InvalidOperationException(message);
    }

    private static readonly JsonSerializerOptions WireJson = new(JsonSerializerDefaults.Web)
    {
        PropertyNamingPolicy = new ResponseNames(),
    };

    private sealed class ResponseNames : JsonNamingPolicy
    {
        public override string ConvertName(string name) =>
            name == "Documents" ? name : CamelCase.ConvertName(name);
    }

    private static HttpResponseMessage Reply(HttpStatusCode status, object body) =>
        new(status) { Content = new StringContent(JsonSerializer.Serialize(body, WireJson)) };

    private static void Check(bool condition, string message)
    {
        if (!condition)
        {
            throw new InvalidOperationException(message);
        }
    }

    private sealed class FakeTransport(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> send
    ) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken
        ) => send(request, cancellationToken);
    }
}
