use std::{path::PathBuf, sync::Arc, time::Duration};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::{any, get},
};
use serde_json::Value;
use tower_http::{services::ServeDir, timeout::TimeoutLayer};

use crate::{routes::health::health, trips::TripRepository};

#[derive(Clone)]
pub struct AppState {
    pub trips: Arc<dyn TripRepository>,
}

pub fn app(trips: Arc<dyn TripRepository>) -> Router {
    let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../frontend/dist");
    Router::new()
        .route("/api/dashboard", any(dashboard_probe))
        .route("/healthz", get(health))
        .with_state(AppState { trips })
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
