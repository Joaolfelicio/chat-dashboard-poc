using System.Globalization;
using DashboardPort.Data;
using static DashboardPort.Http.JsonRequest;

namespace DashboardPort.Features.Trips.GetDetails;

internal static class GetTripDetailsEndpoint
{
    internal static void Map(WebApplication app) => app.MapGet("/api/trips/{id}", Handle);

    private static IResult Handle(string id, BikeShareFixture fixture)
    {
        if (!uint.TryParse(id, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var tripId) ||
            fixture.FindTrip(tripId) is not { } trip)
            return Error(404, "trip_not_found", "That trip could not be found.");

        var row = fixture.ToRow(trip);
        return Results.Ok(new TripDetails(row, row.DestinationStation, trip.DepartureTime, trip.ArrivalTime, trip.DistanceKm));
    }

    private sealed record TripDetails(
        TripRow Trip, string DestinationStation, DateTimeOffset DepartureTime, DateTimeOffset ArrivalTime, double DistanceKm);
}
