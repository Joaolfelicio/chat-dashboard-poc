use std::sync::Arc;

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode, header},
};
use chat_dashboard::{
    domain::DashboardResult,
    error::ApiError,
    router,
    trips::{TripRepository, fixture::FixtureRepository},
};
use serde_json::{Value, json};
use tower::ServiceExt;

fn fixture() -> axum::Router {
    router::local_app(Arc::new(FixtureRepository::load().unwrap()))
}

async fn query(app: axum::Router, value: Value) -> (StatusCode, Value) {
    let response = app
        .oneshot(
            Request::builder()
                .method("QUERY")
                .uri("/api/dashboard")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(value.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    if status == StatusCode::OK {
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    }
    let json =
        serde_json::from_slice(&to_bytes(response.into_body(), 65_536).await.unwrap()).unwrap();
    (status, json)
}

fn body(filters: Value, sort: &str, page: usize) -> Value {
    json!({"templateId":"bike-share","filters":filters,"sort":sort,"page":page})
}

#[tokio::test]
async fn literal_query_returns_the_frozen_fixture_and_stable_sorting() {
    let (status, value) = query(fixture(), body(json!({}), "fixture", 1)).await;
    assert_eq!(status, StatusCode::OK);
    let default: DashboardResult = serde_json::from_value(value).unwrap();
    assert_eq!(default.metrics.matching_trips, 996);
    assert_eq!(default.metrics.active_stations, 6);
    assert_eq!(default.charts.weekly.len(), 12);
    assert_eq!(default.table.rows.len(), 8);
    assert_eq!(default.table.rows[0].id, 1);

    let filters = json!({"dateFrom":"2026-06-01","dateTo":"2026-06-30","station":"downtown","dayType":"weekend"});
    let (status, value) = query(fixture(), body(filters, "duration_desc", 2)).await;
    assert_eq!(status, StatusCode::OK);
    let filtered: DashboardResult = serde_json::from_value(value).unwrap();
    assert_eq!(filtered.metrics.matching_trips, 62);
    assert_eq!(filtered.charts.weekly.len(), 4);
    assert_eq!(
        filtered
            .charts
            .weekly
            .iter()
            .map(|b| b.count)
            .sum::<usize>(),
        62
    );
    assert_eq!(filtered.table.rows[0].id, 698);
}

#[tokio::test]
async fn dashboard_matches_departure_and_arrival_against_their_respective_station_ids() {
    for (filters, count, origin, destination) in [
        (
            json!({"destinationStation":"union"}),
            161,
            None,
            Some("Union"),
        ),
        (json!({"station":"union"}), 156, Some("Union"), None),
        (
            json!({"station":"market","destinationStation":"union"}),
            32,
            Some("Market"),
            Some("Union"),
        ),
        (
            json!({"station":"union","destinationStation":"market"}),
            28,
            Some("Union"),
            Some("Market"),
        ),
    ] {
        let (status, value) = query(fixture(), body(filters, "fixture", 1)).await;
        assert_eq!(status, StatusCode::OK);
        let result: DashboardResult = serde_json::from_value(value).unwrap();
        assert_eq!(result.metrics.matching_trips, count);
        for row in result.table.rows {
            if let Some(origin) = origin {
                assert_eq!(row.origin_station, origin);
            }
            if let Some(destination) = destination {
                assert_eq!(row.destination_station, destination);
            }
        }
    }
}

#[tokio::test]
async fn method_and_error_codes_follow_the_http_contract() {
    let cases = [
        (
            "POST",
            "application/json",
            "{}",
            StatusCode::METHOD_NOT_ALLOWED,
            "method_not_allowed",
        ),
        (
            "QUERY",
            "application/json",
            "{",
            StatusCode::BAD_REQUEST,
            "invalid_json",
        ),
        (
            "QUERY",
            "text/plain",
            "{}",
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "unsupported_media_type",
        ),
        (
            "QUERY",
            "application/json",
            r#"{"templateId":"bike-share","filters":{},"sort":"fixture","page":0}"#,
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_input",
        ),
    ];
    for (method, content_type, body, status, code) in cases {
        let response = fixture()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri("/api/dashboard")
                    .header(header::CONTENT_TYPE, content_type)
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), status);
        if method == "POST" {
            assert_eq!(response.headers()[header::ALLOW], "QUERY");
        }
        let json: Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(json["code"], code);
        assert!(json["message"].is_string());
    }
    struct Unavailable;
    impl TripRepository for Unavailable {
        fn dashboard(
            &self,
            _: chat_dashboard::domain::DashboardQuery,
        ) -> chat_dashboard::storage::RepositoryFuture<'_, DashboardResult> {
            Box::pin(async { Err(ApiError::unavailable()) })
        }
        fn trip(
            &self,
            _: u32,
        ) -> chat_dashboard::storage::RepositoryFuture<'_, chat_dashboard::domain::TripDetail>
        {
            Box::pin(async { Err(ApiError::unavailable()) })
        }
        fn ready(&self) -> chat_dashboard::storage::RepositoryFuture<'_, ()> {
            Box::pin(async { Err(ApiError::unavailable()) })
        }
    }
    let (status, json) = query(
        router::local_app(Arc::new(Unavailable)),
        body(json!({}), "fixture", 1),
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(json["code"], "unavailable");
}

#[tokio::test]
async fn filters_validate_and_empty_pages_are_consistent() {
    let (status, result) = query(
        fixture(),
        body(
            json!({"dateFrom":"2026-06-01","dateTo":"2026-06-14","text":" CeNtRaL "}),
            "fixture",
            1,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(result["metrics"]["matchingTrips"], 26);
    let empty = json!({"text": "nothing matches this"});
    let (status, result) = query(fixture(), body(empty.clone(), "fixture", 1)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        result["table"],
        json!({"page":1,"pageSize":8,"pageCount":1,"rows":[]})
    );
    assert_eq!(result["metrics"]["weekendShare"], Value::Null);
    assert_eq!(
        query(fixture(), body(empty, "fixture", 2)).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    for filters in [
        json!({"dateFrom":"2026-06-31"}),
        json!({"dateFrom":"2026-06-20","dateTo":"2026-06-01"}),
        json!({"text":"a".repeat(101)}),
        json!({"unknown":true}),
    ] {
        assert_eq!(
            query(fixture(), body(filters, "fixture", 1)).await.0,
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }
}
