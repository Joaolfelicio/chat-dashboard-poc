use axum::{Json, extract::State};
use serde_json::{Value, json};

use crate::{error::ApiError, router::AppState};

pub async fn health(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    state.trips.ready().await?;
    Ok(Json(json!({ "status": "ready" })))
}
