use std::sync::Arc;

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use chat_dashboard::{domain::TripDetail, router, trips::fixture::FixtureRepository};
use serde_json::Value;
use tower::ServiceExt;

#[tokio::test]
async fn a_trip_is_read_independently_of_the_active_dashboard_filters() {
    let app = router::local_app(Arc::new(FixtureRepository::load().unwrap()));
    let response = app.clone().oneshot(Request::builder().method("QUERY").uri("/api/dashboard")
        .header("content-type", "application/json")
        .body(Body::from(r#"{"templateId":"bike-share","filters":{"station":"central"},"sort":"fixture","page":1}"#)).unwrap())
        .await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let response = app
        .clone()
        .oneshot(Request::get("/api/trips/984").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let detail: TripDetail =
        serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
    assert_eq!(detail.trip.id, 984);
    assert_eq!(detail.trip.duration_minutes, 70);
    assert_eq!(detail.trip.origin_station, "Market");
    assert_eq!(detail.destination_station, "Union");
    assert!(detail.departure_time < detail.arrival_time);
    assert!(detail.distance_km > 0.0);

    for id in ["99999", "0", "invalid"] {
        let response = app
            .clone()
            .oneshot(
                Request::get(format!("/api/trips/{id}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        let error: Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(error["code"], "trip_not_found");
    }
}
