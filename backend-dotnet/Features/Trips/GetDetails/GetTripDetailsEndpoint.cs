using System.Globalization;
using DashboardPort.Data;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Trips.GetDetails;

internal static class GetTripDetailsEndpoint
{
    internal static void Map(WebApplication app, CosmosTrips? cosmos) =>
        app.MapGet(
            "/api/trips/{id}",
            (string id, BikeShareFixture fixture, CancellationToken cancellation) =>
                Handle(id, fixture, cosmos, cancellation)
        );

    private static async Task<IResult> Handle(
        string id,
        BikeShareFixture fixture,
        CosmosTrips? cosmos,
        CancellationToken cancellation
    )
    {
        if (
            !uint.TryParse(
                id,
                NumberStyles.AllowLeadingSign,
                CultureInfo.InvariantCulture,
                out var tripId
            )
            || tripId == 0
        )
        {
            return NotFound();
        }
        var trip = cosmos is null
            ? fixture.FindTrip(tripId)
            : await cosmos.GetAsync(tripId, cancellation);
        if (trip is null)
        {
            return NotFound();
        }
        var row = fixture.ToRow(trip);
        return Results.Ok(
            new TripDetails(
                row,
                row.DestinationStation,
                trip.DepartureTime,
                trip.ArrivalTime,
                trip.DistanceKm
            )
        );
    }

    private static IResult NotFound() =>
        Error(404, "trip_not_found", "That trip could not be found.");

    private sealed record TripDetails(
        TripRow Trip,
        string DestinationStation,
        DateTimeOffset DepartureTime,
        DateTimeOffset ArrivalTime,
        double DistanceKm
    );
}
