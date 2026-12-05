use std::sync::Arc;

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request, StatusCode},
};
use chat_dashboard::{router, trips::fixture::FixtureRepository};
use serde_json::{Value, json};
use tower::ServiceExt;

const SESSION_A: &str = "a811fc5b-1d59-4f9a-9d14-8a92f29455a6";
const SESSION_B: &str = "b811fc5b-1d59-4f9a-9d14-8a92f29455a6";

fn event(sequence: u8, source: &str, session_id: &str) -> Value {
    json!({
        "interactionId": format!("6011fc5b-1d59-4f9a-9d14-8a92f29455{sequence:02}"),
        "sessionId": session_id, "occurredAt": "2026-06-20T18:00:00Z",
        "templateId": "bike-share", "source": source, "actionKinds":["set_filters"]
    })
}

async fn call(app: &Router, method: Method, path: &str, body: Value) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 16_384).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn post(app: &Router, body: Value) -> (StatusCode, Value) {
    call(app, Method::POST, "/api/analytics/interactions", body).await
}

#[tokio::test]
async fn accepts_metadata_once_and_rejects_conflicting_or_sensitive_fields() {
    let app = router::local_app(Arc::new(FixtureRepository::load().unwrap()));
    let mut chat = event(1, "chat", SESSION_A);
    chat["fromSuggestion"] = json!(true);
    chat["actionKinds"] = json!(["set_filters", "set_page"]);
    assert_eq!(post(&app, chat.clone()).await.0, StatusCode::NO_CONTENT);
    assert_eq!(post(&app, chat.clone()).await.0, StatusCode::NO_CONTENT);
    let mut conflict = chat.clone();
    conflict["occurredAt"] = json!("2026-06-21T00:00:00Z");
    assert_eq!(post(&app, conflict).await.0, StatusCode::CONFLICT);
    for (key, value) in [
        ("prompt", json!("a raw message")),
        ("filters", json!({"text":"Central"})),
        ("actionKinds", json!(["set_filters", "set_filters"])),
        ("interactionId", json!("bad-id")),
        ("occurredAt", json!("2026-06-20T18:00:00-05:00")),
    ] {
        let mut invalid = event(3, "chat", SESSION_A);
        invalid[key] = value;
        assert_eq!(
            post(&app, invalid).await.0,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{key}"
        );
    }
    let mut invalid = event(4, "ui", SESSION_A);
    invalid["fromSuggestion"] = json!(false);
    assert_eq!(
        post(&app, invalid).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
}

#[tokio::test]
async fn report_counts_source_action_and_distinct_active_sessions_in_its_window() {
    let app = router::local_app(Arc::new(FixtureRepository::load().unwrap()));
    for row in [
        event(1, "chat", SESSION_A),
        event(2, "ui", SESSION_A),
        event(3, "ui", SESSION_B),
    ] {
        assert_eq!(post(&app, row).await.0, StatusCode::NO_CONTENT);
    }
    let (status, report) = call(&app, Method::GET, "/api/analytics/report", Value::Null).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(report["totalInteractions"], 3);
    assert_eq!(report["bySource"]["chat"], 1);
    assert_eq!(report["bySourceAndAction"]["ui"]["set_filters"], 2);
    assert_eq!(report["chatInteractionShare"], 1.0 / 3.0);
    assert_eq!(report["activeSessions"], 2);
    assert_eq!(report["chatSessionShare"], 0.5);
    let (_, empty) = call(
        &app,
        Method::GET,
        "/api/analytics/report?to=2026-06-20T18:00:00Z",
        Value::Null,
    )
    .await;
    assert_eq!(empty["totalInteractions"], 0);
    assert_eq!(empty["chatInteractionShare"], Value::Null);
    assert_eq!(empty["chatSessionShare"], Value::Null);
}
