use std::{
    collections::{BTreeMap, btree_map::Entry},
    sync::{Arc, Mutex},
};

use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use chat_dashboard::{
    analytics::AdoptionEvent,
    cosmos::{CosmosClient, ManagedIdentity},
    pilot_data::{operational_report, seed_trips},
};
use serde_json::{Value, json};
use uuid::Uuid;

type Documents = Arc<Mutex<BTreeMap<String, Value>>>;

async fn cosmos(
    State(store): State<Documents>,
    headers: HeaderMap,
    Json(mut document): Json<Value>,
) -> Response {
    assert_eq!(
        headers["x-ms-documentdb-partitionkey"],
        r#"["bike-share-v1"]"#
    );
    let mut store = store.lock().unwrap();
    if headers.contains_key("x-ms-documentdb-isquery") {
        assert_eq!(
            document["parameters"],
            json!([{"name":"@dataset","value":"bike-share-v1"}])
        );
        return Json(json!({"Documents": store.values().collect::<Vec<_>>() })).into_response();
    }
    assert!(!headers.contains_key("x-ms-documentdb-is-upsert"));
    let id = document["id"].as_str().unwrap().to_owned();
    document["_etag"] = json!("fake-metadata");
    match store.entry(id) {
        Entry::Vacant(entry) => {
            entry.insert(document);
            StatusCode::CREATED.into_response()
        }
        Entry::Occupied(_) => StatusCode::CONFLICT.into_response(),
    }
}

#[tokio::test]
async fn seed_checks_all_996_documents_accepts_reruns_and_rejects_conflicts() {
    let store: Documents = Arc::default();
    let app = Router::new()
        .route("/token", get(|| async {
            Json(json!({"access_token":"fake", "expires_on": (chrono::Utc::now().timestamp() + 3600).to_string()}))
        }))
        .route("/dbs/test/colls/trips/docs", post(cosmos))
        .with_state(store.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let identity = ManagedIdentity::new(
        format!("{endpoint}/token").parse().unwrap(),
        "fake",
        Uuid::from_u128(1),
    )
    .unwrap();
    let client = CosmosClient::new(endpoint.parse().unwrap(), identity).unwrap();

    for expected_creates in [996, 0] {
        let report = seed_trips(&client, "test").await.unwrap();
        assert_eq!(
            (report.dataset_id, report.created, report.verified),
            ("bike-share-v1", expected_creates, 996)
        );
    }
    store.lock().unwrap().get_mut("715").unwrap()["durationMinutes"] = json!(1999);
    let failure = seed_trips(&client, "test").await.unwrap_err();
    assert!(failure.contains("Conflicting stored trip 715"));
    let data = store.lock().unwrap();
    assert_eq!(data.len(), 996);
    assert_eq!(data["715"]["durationMinutes"], 1999);
    task.abort();
}

#[test]
fn report_includes_utc_days_action_kind_suggestion_source_and_both_adoption_shares() {
    let base = json!({
        "interactionId":"00000000-0000-0000-0000-000000000010",
        "sessionId":"00000000-0000-0000-0000-000000000011",
        "occurredAt":"2026-06-01T21:12:00Z",
        "templateId":"bike-share", "source":"chat",
        "actionKinds":["set_filters"], "fromSuggestion":true
    });
    let mut typed = base.clone();
    typed["interactionId"] = json!("00000000-0000-0000-0000-000000000012");
    typed["occurredAt"] = json!("2026-06-02T00:00:00Z");
    typed["fromSuggestion"] = json!(false);
    let mut manual = typed.clone();
    manual["interactionId"] = json!("00000000-0000-0000-0000-000000000013");
    manual["sessionId"] = json!("00000000-0000-0000-0000-000000000014");
    manual["source"] = json!("ui");
    manual.as_object_mut().unwrap().remove("fromSuggestion");
    let events: Vec<AdoptionEvent> = [base, typed, manual]
        .into_iter()
        .map(|doc| serde_json::from_value(doc).unwrap())
        .collect();
    let report = serde_json::to_value(operational_report(&events)).unwrap();
    assert_eq!(report["total"]["chatInteractionShare"], 2.0 / 3.0);
    assert_eq!(report["total"]["chatSessionShare"], 0.5);
    assert_eq!(
        report["total"]["bySourceAndAction"]["chat"]["set_filters"],
        2
    );
    assert_eq!(report["byUtcDate"]["2026-06-02"]["bySource"]["ui"], 1);
    assert_eq!(
        report["chatSuggestionAttribution"],
        json!({"fromSuggestion":1,"typed":1,"unknown":0})
    );
}
