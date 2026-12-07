use axum::{
    Json,
    extract::{Request, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};

use crate::{
    domain::DashboardQuery,
    error::{ApiError, json_body},
    router::AppState,
};

pub async fn dashboard(
    State(state): State<AppState>,
    request: Request,
) -> Result<Response, ApiError> {
    let result = if request.method().as_str() == "QUERY" {
        let projection = request.headers().get("dashboard-projection");
        let table_only = match projection {
            None => false,
            Some(value) if value == "table" => true,
            Some(_) => {
                return Err(ApiError::invalid(
                    "Use the table dashboard projection or omit it.",
                ));
            }
        };
        let query = json_body::<DashboardQuery>(request).await?;
        if table_only {
            Json(state.trips.table_rows(query).await?).into_response()
        } else {
            Json(state.trips.dashboard(query).await?).into_response()
        }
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
