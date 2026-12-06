use std::{path::PathBuf, sync::Arc, time::Duration};

use axum::{
    Router,
    extract::DefaultBodyLimit,
    http::StatusCode,
    routing::{any, get, post},
};
use tower_http::{services::ServeDir, timeout::TimeoutLayer};

use crate::{
    analytics::{AdoptionRepository, memory::MemoryAdoption},
    assistant::{AssistantProvider, Stub},
    routes::{
        adoption, dashboard::dashboard, health::health, interpret::interpret, trips::get_trip,
    },
    trips::TripRepository,
};

#[derive(Clone)]
pub struct AppState {
    pub trips: Arc<dyn TripRepository>,
    pub assistant: Arc<dyn AssistantProvider>,
    pub adoption: Arc<dyn AdoptionRepository>,
}

pub fn local_app(trips: Arc<dyn TripRepository>) -> Router {
    app_with_provider(trips, Arc::new(Stub))
}

pub fn app_with_provider(
    trips: Arc<dyn TripRepository>,
    assistant: Arc<dyn AssistantProvider>,
) -> Router {
    app_with_repositories(trips, assistant, Arc::new(MemoryAdoption::default()))
}

pub fn app_with_repositories(
    trips: Arc<dyn TripRepository>,
    assistant: Arc<dyn AssistantProvider>,
    adoption: Arc<dyn AdoptionRepository>,
) -> Router {
    let assets = std::env::var_os("APP_ASSETS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../frontend/dist"));
    Router::new()
        .route("/api/dashboard", any(dashboard))
        .route("/healthz", get(health))
        .route("/api/trips/{id}", get(get_trip))
        .route("/api/assistant/interpret", post(interpret))
        .route("/api/analytics/interactions", post(adoption::record))
        .route("/api/analytics/report", get(adoption::report))
        .with_state(AppState {
            trips,
            assistant,
            adoption,
        })
        .layer(DefaultBodyLimit::max(16 * 1024))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::SERVICE_UNAVAILABLE,
            Duration::from_secs(10),
        ))
        .fallback_service(ServeDir::new(assets))
}
