use std::sync::Arc;

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use chat_dashboard::{
    domain::{FilterPatch, FilterSet},
    error::ApiError,
    router,
    trips::{TripRepository, fixture::FixtureRepository},
};
use serde_json::{Value, json};
use tower::ServiceExt;

#[test]
fn fixture_loads_and_filter_patch_distinguishes_missing_from_null() {
    let fixture = FixtureRepository::load().expect("valid versioned fixture");
    let dataset = fixture.dataset().expect("ready fixture");
    assert_eq!((dataset.trips.len(), dataset.stations.len()), (996, 6));

    let filters: FilterSet =
        serde_json::from_value(json!({ "text": "old search", "station": "downtown" })).unwrap();
    let patch: FilterPatch = serde_json::from_value(json!({ "text": null })).unwrap();
    let result = patch.apply(&filters);
    assert_eq!(result.text, None);
    assert_eq!(result.station, filters.station);
    assert_eq!(serde_json::to_value(patch).unwrap(), json!({"text": null}));
}

struct Unavailable;

impl TripRepository for Unavailable {
    fn dashboard(
        &self,
        _: chat_dashboard::domain::DashboardQuery,
    ) -> chat_dashboard::storage::RepositoryFuture<'_, chat_dashboard::domain::DashboardResult>
    {
        Box::pin(async { Err(ApiError::unavailable()) })
    }
    fn trip(
        &self,
        _: u32,
    ) -> chat_dashboard::storage::RepositoryFuture<'_, chat_dashboard::domain::TripDetail> {
        Box::pin(async { Err(ApiError::unavailable()) })
    }
    fn ready(&self) -> chat_dashboard::storage::RepositoryFuture<'_, ()> {
        Box::pin(async { Err(ApiError::unavailable()) })
    }
}

#[tokio::test]
async fn readiness_follows_the_configured_source() {
    for (trips, status, expected) in [
        (
            Arc::new(FixtureRepository::load().unwrap()) as Arc<dyn TripRepository>,
            StatusCode::OK,
            json!({"status": "ready"}),
        ),
        (
            Arc::new(Unavailable) as Arc<dyn TripRepository>,
            StatusCode::SERVICE_UNAVAILABLE,
            json!({"code": "unavailable", "message": "The dashboard service is temporarily unavailable."}),
        ),
    ] {
        let response = router::local_app(trips)
            .oneshot(Request::get("/healthz").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), status);
        let bytes = to_bytes(response.into_body(), 1024).await.unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&bytes).unwrap(), expected);
    }
}
