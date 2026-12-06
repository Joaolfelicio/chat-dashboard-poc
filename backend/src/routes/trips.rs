use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};

use crate::{dashboard::query::trip_row, domain::TripDetail, error::ApiError, router::AppState};

pub async fn get_trip(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<TripDetail>, ApiError> {
    let dataset = state.trips.dataset()?;
    let trip = id
        .parse()
        .ok()
        .and_then(|id| dataset.trip(id))
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::NOT_FOUND,
                "trip_not_found",
                "That trip could not be found.",
            )
        })?;
    let origin = dataset
        .station(trip.origin_station_id)
        .ok_or_else(ApiError::unavailable)?;
    let destination = dataset
        .station(trip.destination_station_id)
        .ok_or_else(ApiError::unavailable)?;
    Ok(Json(TripDetail {
        trip: trip_row(trip, origin, destination),
        destination_station: destination.name.clone(),
        departure_time: trip.departure_time,
        arrival_time: trip.arrival_time,
        distance_km: trip.distance_km,
    }))
}
