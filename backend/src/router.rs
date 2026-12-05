use std::{path::PathBuf, sync::Arc, time::Duration};

use axum::{
    Router,
    extract::DefaultBodyLimit,
    http::StatusCode,
    routing::{any, get},
};
use tower_http::{services::ServeDir, timeout::TimeoutLayer};

use crate::{
    routes::{dashboard::dashboard, health::health},
    trips::TripRepository,
};

#[derive(Clone)]
pub struct AppState {
    pub trips: Arc<dyn TripRepository>,
}

pub fn app(trips: Arc<dyn TripRepository>) -> Router {
    let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../frontend/dist");
    Router::new()
        .route("/api/dashboard", any(dashboard))
        .route("/healthz", get(health))
        .with_state(AppState { trips })
        .layer(DefaultBodyLimit::max(16 * 1024))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::SERVICE_UNAVAILABLE,
            Duration::from_secs(10),
        ))
        .fallback_service(ServeDir::new(assets))
}
