use axum::{
    Json,
    extract::{Query, Request, State, rejection::QueryRejection},
    http::StatusCode,
};

use crate::{
    analytics::{
        AdoptionEvent,
        report::{AdoptionReport, ReportWindow},
    },
    error::{ApiError, json_body},
    router::AppState,
};

pub async fn record(
    State(state): State<AppState>,
    request: Request,
) -> Result<StatusCode, ApiError> {
    let event = json_body::<AdoptionEvent>(request).await?;
    state.adoption.record(event).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn report(
    State(state): State<AppState>,
    query: Result<Query<ReportWindow>, QueryRejection>,
) -> Result<Json<AdoptionReport>, ApiError> {
    let Query(window) =
        query.map_err(|_| ApiError::invalid("Use valid report timestamps and session IDs."))?;
    window.validate()?;
    Ok(Json(state.adoption.report(window).await?))
}
