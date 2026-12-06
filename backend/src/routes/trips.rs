use axum::{
    Json,
    extract::{Path, State},
};

use crate::{domain::TripDetail, error::ApiError, router::AppState};

pub async fn get_trip(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<TripDetail>, ApiError> {
    let id = id.parse().map_err(|_| ApiError::trip_not_found())?;
    state.trips.trip(id).await.map(Json)
}
