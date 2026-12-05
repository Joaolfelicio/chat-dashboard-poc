use std::{path::PathBuf, time::Duration};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::any,
};
use serde_json::Value;
use tower_http::{services::ServeDir, timeout::TimeoutLayer};

pub fn app() -> Router {
    let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../frontend/dist");
    Router::new()
        .route("/api/dashboard", any(dashboard_probe))
        .layer(DefaultBodyLimit::max(16 * 1024))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::SERVICE_UNAVAILABLE,
            Duration::from_secs(10),
        ))
        .fallback_service(ServeDir::new(assets))
}

async fn dashboard_probe(request: Request) -> Response {
    if request.method().as_str() != "QUERY" {
        return (StatusCode::METHOD_NOT_ALLOWED, [(header::ALLOW, "QUERY")]).into_response();
    }
    use axum::extract::FromRequest;
    match Json::<Value>::from_request(request, &()).await {
        Ok(payload) => ([(header::CACHE_CONTROL, "no-store")], payload).into_response(),
        Err(error) => error.into_response(),
    }
}
