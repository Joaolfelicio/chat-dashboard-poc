use axum::{
    Json,
    extract::{Request, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};

use crate::{
    dashboard::query,
    domain::DashboardQuery,
    error::{ApiError, json_body},
    router::AppState,
};

pub async fn dashboard(
    State(state): State<AppState>,
    request: Request,
) -> Result<Response, ApiError> {
    let result = if request.method().as_str() == "QUERY" {
        let request = json_body::<DashboardQuery>(request).await?;
        Json(query::run(state.trips.dataset()?, request)?).into_response()
    } else {
        (
            [(header::ALLOW, "QUERY")],
            ApiError::new(
                StatusCode::METHOD_NOT_ALLOWED,
                "method_not_allowed",
                "Use QUERY on the dashboard endpoint.",
            ),
        )
            .into_response()
    };
    Ok(([(header::CACHE_CONTROL, "no-store")], result).into_response())
}
