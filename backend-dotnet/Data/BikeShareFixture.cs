using System.Text.Json;

namespace DashboardPort.Data;

internal sealed record Station(string Id, string Name, bool Downtown);

internal sealed record Trip(
    uint Id,
    DateOnly ServiceDate,
    string OriginStationId,
    string DestinationStationId,
    string BikeType,
    uint DurationMinutes,
    DateTimeOffset DepartureTime,
    DateTimeOffset ArrivalTime,
    double DistanceKm
);

internal sealed record TripRow(
    uint Id,
    DateOnly ServiceDate,
    string OriginStation,
    string DestinationStation,
    string BikeType,
    uint DurationMinutes
);

internal sealed class BikeShareFixture
{
    private BikeShareFixture(FixtureData data)
    {
        Stations = data.Stations;
        Trips = data.Trips;
        StationsById = data.Stations.ToDictionary(station => station.Id);
        Start = data.Trips.Min(trip => trip.ServiceDate);
        End = data.Trips.Max(trip => trip.ServiceDate);
    }

    internal IReadOnlyList<Station> Stations { get; }
    internal IReadOnlyDictionary<string, Station> StationsById { get; }
    internal IReadOnlyList<Trip> Trips { get; }
    internal DateOnly Start { get; }
    internal DateOnly End { get; }

    internal static BikeShareFixture Load(string path)
    {
        using var stream = File.OpenRead(path);
        var data = JsonSerializer.Deserialize<FixtureData>(
            stream,
            new JsonSerializerOptions(JsonSerializerDefaults.Web)
        );
        if (data is null || data.DatasetId != "bike-share-v1" || data.Trips.Length == 0)
        {
            throw new InvalidDataException("Expected the versioned bike-share fixture.");
        }
        return new BikeShareFixture(data);
    }

    internal BikeShareFixture WithTrips(Trip[] trips) =>
        new(new FixtureData("bike-share-v1", Stations.ToArray(), trips));

    internal string? FindStation(string name) =>
        Stations
            .FirstOrDefault(station =>
                station.Name.Equals(name, StringComparison.OrdinalIgnoreCase)
                || station.Id.Equals(name, StringComparison.OrdinalIgnoreCase)
            )
            ?.Id;

    internal Trip? FindTrip(uint tripId) => Trips.FirstOrDefault(trip => trip.Id == tripId);

    internal TripRow ToRow(Trip trip) =>
        new(
            trip.Id,
            trip.ServiceDate,
            StationsById[trip.OriginStationId].Name,
            StationsById[trip.DestinationStationId].Name,
            trip.BikeType,
            trip.DurationMinutes
        );

    private sealed record FixtureData(string DatasetId, Station[] Stations, Trip[] Trips);
}
