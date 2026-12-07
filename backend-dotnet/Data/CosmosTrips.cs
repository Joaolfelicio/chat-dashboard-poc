using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using DashboardPort.Features.Dashboard.Query;
using DashboardPort.Infrastructure;

namespace DashboardPort.Data;

internal sealed class TripStorageException(Exception? cause = null)
    : Exception("Cosmos trips are unavailable.", cause);

internal sealed class CosmosTrips(CosmosDocuments cosmos, BikeShareFixture catalog) : IDisposable
{
    private const string Dataset = "bike-share-v1";
    private const string Collection = "trips";
    private const string SelectTrips = """
        SELECT VALUE {"id":c.tripId,"serviceDate":c.serviceDate,"originStationId":c.originStationId,"destinationStationId":c.destinationStationId,"bikeType":c.bikeType,"departureTime":c.departureTime,"arrivalTime":c.arrivalTime,"durationMinutes":c.durationMinutes,"distanceKm":c.distanceKm}
        FROM c WHERE c.datasetId = @dataset
        """;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
        PropertyNameCaseInsensitive = false,
    };
    private readonly SemaphoreSlim snapshotLock = new(1);
    private BikeShareFixture? assistantSnapshot;

    internal async Task<Trip[]> QueryAsync(
        DashboardQuery query,
        bool pageOnly,
        CancellationToken cancellation
    )
    {
        var filters = query.Filters;
        var sql = new StringBuilder(SelectTrips);
        var parameters = new List<Parameter> { new("@dataset", Dataset) };

        if (filters.DateFrom is { } start)
        {
            Bind("c.serviceDate >= @from", "@from", start);
        }
        if (filters.DateTo is { } end)
        {
            Bind("c.serviceDate <= @to", "@to", end);
        }
        if (filters.Station == "downtown")
        {
            sql.Append(" AND c.originDowntown = true");
        }
        else if (filters.Station is { } origin)
        {
            Bind("c.originStationId = @origin", "@origin", origin);
        }
        if (filters.DestinationStation is { } destination)
        {
            Bind("c.destinationStationId = @destination", "@destination", destination);
        }
        if (filters.DayType is { } dayType)
        {
            Bind("c.dayType = @day", "@day", dayType);
        }
        if (filters.DayOfWeek is not null)
        {
            var dates = Enumerable
                .Range(0, catalog.End.DayNumber - catalog.Start.DayNumber + 1)
                .Select(catalog.Start.AddDays)
                .Where(date => filters.MatchesDay(date.DayOfWeek))
                .ToArray();
            if (dates.Length == 0)
            {
                return [];
            }
            Bind("ARRAY_CONTAINS(@serviceDays, c.serviceDate)", "@serviceDays", dates);
        }
        if (filters.BikeType is { } bike)
        {
            Bind("c.bikeType = @bike", "@bike", bike);
        }
        if (filters.MinDurationMinutes is { } minutes)
        {
            Bind("c.durationMinutes >= @minimum", "@minimum", minutes);
        }
        if (filters.SearchTerm() is { Length: > 0 } text)
        {
            Bind(
                "EXISTS(SELECT VALUE label FROM label IN c.searchLabels WHERE CONTAINS(label, @text))",
                "@text",
                text.ToLowerInvariant()
            );
        }
        sql.Append(
            query.Sort switch
            {
                "duration_asc" => " ORDER BY c.durationMinutes ASC, c.tripId ASC",
                "duration_desc" => " ORDER BY c.durationMinutes DESC, c.tripId ASC",
                _ => " ORDER BY c.tripId ASC",
            }
        );

        var limit = catalog.Trips.Count;
        if (pageOnly)
        {
            var offset = ((long)query.Page - 1) * DashboardView.PageSize;
            if (offset >= limit)
            {
                return [];
            }
            sql.Append(" OFFSET @offset LIMIT @limit");
            limit = DashboardView.PageSize;
            parameters.Add(new("@offset", offset));
            parameters.Add(new("@limit", limit));
        }

        return await QueryDocumentsAsync(sql.ToString(), parameters, limit, cancellation);

        void Bind(string clause, string name, object value)
        {
            sql.Append(" AND ").Append(clause);
            parameters.Add(new(name, value));
        }
    }

    internal Task<Trip?> GetAsync(uint id, CancellationToken cancellation) =>
        WithDeadline<Trip?>(
            async deadline =>
            {
                var textId = id.ToString(CultureInfo.InvariantCulture);
                using var reply = await cosmos.SendAsync(
                    Collection,
                    Dataset,
                    HttpMethod.Get,
                    deadline,
                    id: textId
                );
                if (reply.StatusCode == HttpStatusCode.NotFound)
                {
                    return null;
                }
                reply.EnsureSuccessStatusCode();
                using var payload = JsonDocument.Parse(
                    await reply.Content.ReadAsByteArrayAsync(deadline)
                );
                var record = payload.RootElement.Deserialize<TripDocument>(Json);
                if (
                    record is null
                    || record.Id != textId
                    || record.DatasetId != Dataset
                    || record.TripId != id
                )
                {
                    throw new TripStorageException();
                }
                var trip = new Trip(
                    record.TripId,
                    record.ServiceDate,
                    record.OriginStationId,
                    record.DestinationStationId,
                    record.BikeType,
                    record.DurationMinutes,
                    record.DepartureTime,
                    record.ArrivalTime,
                    record.DistanceKm
                );
                VerifyTrip(trip);
                return trip;
            },
            cancellation
        );

    // The dataset is seeded immutably. The assistant can reuse a verified snapshot across turns.
    internal async Task<BikeShareFixture> AssistantDataAsync(CancellationToken cancellation)
    {
        await snapshotLock.WaitAsync(cancellation);
        try
        {
            if (assistantSnapshot is not null)
            {
                return assistantSnapshot;
            }
            var trips = await QueryDocumentsAsync(
                SelectTrips + " ORDER BY c.tripId ASC",
                [new Parameter("@dataset", Dataset)],
                catalog.Trips.Count,
                cancellation
            );
            if (
                !trips
                    .Select(trip => trip.Id)
                    .SequenceEqual(catalog.Trips.Select(trip => trip.Id).Order())
            )
            {
                throw new TripStorageException();
            }
            assistantSnapshot = catalog.WithTrips(trips);
            return assistantSnapshot;
        }
        finally
        {
            snapshotLock.Release();
        }
    }

    private Task<Trip[]> QueryDocumentsAsync(
        string sql,
        IReadOnlyList<Parameter> parameters,
        int maxTrips,
        CancellationToken cancellation
    ) =>
        WithDeadline(
            async deadline =>
            {
                var body = JsonSerializer.SerializeToUtf8Bytes(
                    new { query = sql, parameters },
                    Json
                );
                var rows = new List<Trip>();
                var ids = new HashSet<uint>();
                var seenTokens = new HashSet<string>(StringComparer.Ordinal);
                string? continuation = null;
                do
                {
                    using var reply = await cosmos.SendAsync(
                        Collection,
                        Dataset,
                        HttpMethod.Post,
                        deadline,
                        body: body,
                        query: true,
                        continuation: continuation
                    );
                    reply.EnsureSuccessStatusCode();
                    var page = JsonSerializer.Deserialize<QueryResult>(
                        await reply.Content.ReadAsByteArrayAsync(deadline),
                        Json
                    );
                    if (page?.Documents is not { } trips || trips.Length > maxTrips - rows.Count)
                    {
                        throw new TripStorageException();
                    }
                    foreach (var trip in trips)
                    {
                        if (trip is null || !ids.Add(trip.Id))
                        {
                            throw new TripStorageException();
                        }
                        VerifyTrip(trip);
                        rows.Add(trip);
                    }

                    continuation = reply.Headers.TryGetValues("x-ms-continuation", out var values)
                        ? values.FirstOrDefault()
                        : null;
                    if (
                        continuation is { Length: > 0 }
                        && (seenTokens.Count >= 128 || !seenTokens.Add(continuation))
                    )
                    {
                        throw new TripStorageException();
                    }
                } while (!string.IsNullOrEmpty(continuation));
                return rows.ToArray();
            },
            cancellation
        );

    private void VerifyTrip(Trip trip)
    {
        if (
            trip.Id == 0
            || trip.ServiceDate < catalog.Start
            || trip.ServiceDate > catalog.End
            || !catalog.StationsById.ContainsKey(trip.OriginStationId)
            || !catalog.StationsById.ContainsKey(trip.DestinationStationId)
            || trip.BikeType is not ("classic" or "e-bike")
            || !double.IsFinite(trip.DistanceKm)
        )
        {
            throw new TripStorageException();
        }
    }

    private static async Task<T> WithDeadline<T>(
        Func<CancellationToken, Task<T>> run,
        CancellationToken cancellation
    )
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        deadline.CancelAfter(TimeSpan.FromSeconds(12));
        try
        {
            return await run(deadline.Token);
        }
        catch (OperationCanceledException error) when (!cancellation.IsCancellationRequested)
        {
            throw new TripStorageException(error);
        }
        catch (Exception error) when (error is HttpRequestException or JsonException)
        {
            throw new TripStorageException(error);
        }
    }

    public void Dispose() => snapshotLock.Dispose();

    private sealed record Parameter(string Name, object Value);

    private sealed record QueryResult([property: JsonPropertyName("Documents")] Trip[] Documents);

    private sealed record TripDocument(
        string Id,
        string DatasetId,
        uint TripId,
        DateOnly ServiceDate,
        string OriginStationId,
        string DestinationStationId,
        string BikeType,
        uint DurationMinutes,
        DateTimeOffset DepartureTime,
        DateTimeOffset ArrivalTime,
        double DistanceKm
    );
}
