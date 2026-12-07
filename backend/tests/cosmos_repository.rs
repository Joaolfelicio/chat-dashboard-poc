use std::{
    collections::{BTreeMap, HashMap},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
};

use axum::{
    Json, Router,
    body::{Body, to_bytes},
    extract::{Path, Query, State},
    http::{HeaderMap, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use chat_dashboard::{
    analytics::cosmos::CosmosAdoption,
    assistant::Stub,
    cosmos::{CosmosClient, ManagedIdentity},
    router,
    trips::{
        DATASET_ID,
        cosmos::{CosmosTrips, hosted_trip_document},
        fixture::FixtureRepository,
    },
};
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

const IDENTITY_ID: Uuid = Uuid::from_u128(42);
const PILOT: &str = "test-pilot";
const QUERY_ROUTE: &str = "/api/dashboard";
const EVENTS_ROUTE: &str = "/api/analytics/interactions";

struct FakeCosmos {
    trips: Vec<Value>,
    events: Mutex<HashMap<String, Value>>,
    token_calls: AtomicUsize,
    continuation_calls: AtomicUsize,
    queries: Mutex<Vec<Value>>,
    trip_rows_sent: AtomicUsize,
}

struct RunningCosmos {
    state: Arc<FakeCosmos>,
    router: Router,
    server: tokio::task::JoinHandle<()>,
}

impl Drop for RunningCosmos {
    fn drop(&mut self) {
        self.server.abort();
    }
}

async fn hosted() -> RunningCosmos {
    let fixture = FixtureRepository::load().unwrap();
    let dataset = fixture.dataset().unwrap();
    let state = Arc::new(FakeCosmos {
        trips: dataset
            .trips
            .iter()
            .map(|trip| hosted_trip_document(dataset, trip).unwrap())
            .collect(),
        events: Mutex::default(),
        token_calls: AtomicUsize::default(),
        continuation_calls: AtomicUsize::default(),
        queries: Mutex::default(),
        trip_rows_sent: AtomicUsize::default(),
    });
    let fake = Router::new()
        .route("/msi/token", get(token))
        .route("/dbs/pilot/colls/{container}/docs", post(documents))
        .route("/dbs/pilot/colls/{container}/docs/{id}", get(point_read))
        .with_state(state.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}/", listener.local_addr().unwrap());
    let identity = ManagedIdentity::new(
        format!("{endpoint}msi/token").parse().unwrap(),
        "synthetic-identity-header",
        IDENTITY_ID,
    )
    .unwrap();
    let cosmos = CosmosClient::new(endpoint.parse().unwrap(), identity).unwrap();
    let router = router::app_with_repositories(
        Arc::new(CosmosTrips::new(cosmos.clone(), "pilot".into()).unwrap()),
        Arc::new(Stub),
        Arc::new(CosmosAdoption::new(cosmos, "pilot".into(), PILOT.into())),
    );
    let server = tokio::spawn(async move { axum::serve(listener, fake).await.unwrap() });
    RunningCosmos {
        state,
        router,
        server,
    }
}

async fn token(
    State(state): State<Arc<FakeCosmos>>,
    Query(params): Query<BTreeMap<String, String>>,
    headers: HeaderMap,
) -> Json<Value> {
    assert_eq!(headers["x-identity-header"], "synthetic-identity-header");
    assert_eq!(params["resource"], "https://cosmos.azure.com/");
    assert_eq!(params["api-version"], "2019-08-01");
    assert_eq!(params["client_id"], IDENTITY_ID.to_string());
    state.token_calls.fetch_add(1, Ordering::Relaxed);
    Json(json!({
        "access_token": "synthetic.token",
        "expires_on": (chrono::Utc::now().timestamp() + 3600).to_string(),
    }))
}

fn cosmos_headers(headers: &HeaderMap, container: &str) {
    assert_eq!(
        headers["authorization"],
        "type%3Daad%26ver%3D1.0%26sig%3Dsynthetic.token"
    );
    assert_eq!(headers["x-ms-version"], "2018-12-31");
    assert!(headers["x-ms-date"].to_str().unwrap().ends_with(" GMT"));
    let partition = if container == "trips" {
        DATASET_ID
    } else {
        PILOT
    };
    assert_eq!(
        headers["x-ms-documentdb-partitionkey"],
        json!([partition]).to_string()
    );
    assert!(!headers.contains_key("x-identity-header"));
}

async fn point_read(
    State(state): State<Arc<FakeCosmos>>,
    Path((container, id)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    cosmos_headers(&headers, &container);
    let record = match container.as_str() {
        "trips" => state
            .trips
            .iter()
            .find(|trip| trip["id"] == id)
            .cloned()
            .map(|mut trip| {
                trip["distanceKm"] = json!(7.125); // Distinguish Cosmos from the embedded fixture.
                trip["_rid"] = json!("trip-system-metadata");
                trip
            }),
        "adoption" => state
            .events
            .lock()
            .unwrap()
            .get(&id)
            .cloned()
            .map(|mut event| {
                event["_rid"] = json!("adoption-system-metadata");
                event
            }),
        _ => panic!("Unexpected container: {container}"),
    };
    record.map_or_else(
        || StatusCode::NOT_FOUND.into_response(),
        |record| Json(record).into_response(),
    )
}

async fn documents(
    State(state): State<Arc<FakeCosmos>>,
    Path(container): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> Response {
    cosmos_headers(&headers, &container);
    if !headers.contains_key("x-ms-documentdb-isquery") {
        assert_eq!(container, "adoption");
        assert!(!headers.contains_key("x-ms-documentdb-is-upsert"));
        assert!(payload.get("ttl").is_none());
        assert_eq!(payload["pilotId"], PILOT);
        assert_eq!(payload["id"], payload["interactionId"]);
        assert!(payload["occurredAt"].as_str().unwrap().ends_with('Z'));
        let id = payload["id"].as_str().unwrap().to_owned();
        let mut events = state.events.lock().unwrap();
        if let std::collections::hash_map::Entry::Vacant(entry) = events.entry(id) {
            entry.insert(payload);
            return StatusCode::CREATED.into_response();
        }
        return StatusCode::CONFLICT.into_response();
    }

    assert_eq!(headers["content-type"], "application/query+json");
    assert_eq!(headers["x-ms-documentdb-isquery"], "True");
    let sql = payload["query"].as_str().unwrap();
    let params: BTreeMap<_, _> = payload["parameters"]
        .as_array()
        .unwrap()
        .iter()
        .map(|param| (param["name"].as_str().unwrap(), &param["value"]))
        .collect();
    state.queries.lock().unwrap().push(payload.clone());
    let rows = match container.as_str() {
        "trips" => trip_query(&state.trips, sql, &params),
        "adoption" => {
            assert_eq!(params["@pilot"], PILOT);
            assert!(sql.contains("c.pilotId = @pilot"));
            let events = state.events.lock().unwrap();
            events
                .values()
                .filter(|event| {
                    params
                        .get("@from")
                        .is_none_or(|from| event["occurredAt"].as_str() >= from.as_str())
                        && params
                            .get("@to")
                            .is_none_or(|to| event["occurredAt"].as_str() < to.as_str())
                        && params
                            .get("@session")
                            .is_none_or(|id| &event["sessionId"] == *id)
                })
                .cloned()
                .map(|mut event| {
                    let fields = event.as_object_mut().unwrap();
                    fields.remove("pilotId");
                    fields.remove("id");
                    event
                })
                .collect()
        }
        _ => panic!("Unexpected container: {container}"),
    };

    if let Some(continuation) = headers.get("x-ms-continuation") {
        let offset = continuation.to_str().unwrap().parse::<usize>().unwrap();
        state.continuation_calls.fetch_add(1, Ordering::Relaxed);
        if container == "trips" {
            state
                .trip_rows_sent
                .fetch_add((rows.len() - offset).min(100), Ordering::Relaxed);
        }
        return page(&rows, offset);
    }
    // Azure can emit an empty page with a continuation token.
    ([("x-ms-continuation", "0")], Json(json!({"Documents":[]}))).into_response()
}

fn page(rows: &[Value], offset: usize) -> Response {
    let end = (offset + 100).min(rows.len());
    let body = Json(json!({"Documents": &rows[offset..end]}));
    if end < rows.len() {
        ([("x-ms-continuation", end.to_string())], body).into_response()
    } else {
        body.into_response()
    }
}

fn trip_query(trips: &[Value], sql: &str, params: &BTreeMap<&str, &Value>) -> Vec<Value> {
    assert_eq!(params["@dataset"], DATASET_ID);
    assert!(sql.contains("c.datasetId = @dataset"));
    for (key, predicate) in [
        ("@from", "c.serviceDate >= @from"),
        ("@to", "c.serviceDate <= @to"),
        ("@origin", "c.originStationId = @origin"),
        ("@destination", "c.destinationStationId = @destination"),
        ("@day", "c.dayType = @day"),
        (
            "@serviceDays",
            "ARRAY_CONTAINS(@serviceDays, c.serviceDate)",
        ),
        ("@bike", "c.bikeType = @bike"),
        ("@minimum", "c.durationMinutes >= @minimum"),
        ("@text", "CONTAINS(label, @text)"),
    ] {
        assert_eq!(params.contains_key(key), sql.contains(predicate), "{sql}");
    }
    let mut hits: Vec<_> = trips
        .iter()
        .filter(|trip| {
            params
                .get("@from")
                .is_none_or(|value| trip["serviceDate"].as_str() >= value.as_str())
                && params
                    .get("@to")
                    .is_none_or(|value| trip["serviceDate"].as_str() <= value.as_str())
                && params
                    .get("@origin")
                    .is_none_or(|value| &trip["originStationId"] == *value)
                && params
                    .get("@destination")
                    .is_none_or(|value| &trip["destinationStationId"] == *value)
                && params
                    .get("@day")
                    .is_none_or(|value| &trip["dayType"] == *value)
                && params
                    .get("@serviceDays")
                    .is_none_or(|value| value.as_array().unwrap().contains(&trip["serviceDate"]))
                && params
                    .get("@bike")
                    .is_none_or(|value| &trip["bikeType"] == *value)
                && params
                    .get("@minimum")
                    .is_none_or(|value| trip["durationMinutes"].as_u64() >= value.as_u64())
                && params.get("@text").is_none_or(|value| {
                    trip["searchLabels"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|label| label.as_str().unwrap().contains(value.as_str().unwrap()))
                })
                && (!sql.contains("c.originDowntown = true") || trip["originDowntown"] == true)
        })
        .collect();
    let ordered = sql.split(" ORDER BY ").nth(1).unwrap();
    let (order, offset, limit) = if let Some((order, suffix)) = ordered.split_once(" OFFSET ") {
        assert_eq!(suffix, "@offset LIMIT @limit");
        assert_eq!(params["@limit"], 8);
        (order, params["@offset"].as_u64().unwrap() as usize, 8)
    } else {
        assert!(!params.contains_key("@offset"));
        (ordered, 0, hits.len())
    };
    hits.sort_by_key(|trip| {
        let id = trip["tripId"].as_u64().unwrap();
        let duration = trip["durationMinutes"].as_i64().unwrap();
        match order {
            "c.tripId ASC" => (0, id),
            "c.durationMinutes ASC, c.tripId ASC" => (duration, id),
            "c.durationMinutes DESC, c.tripId ASC" => (-duration, id),
            _ => panic!("Unexpected order: {order}"),
        }
    });
    hits.into_iter()
        .skip(offset)
        .take(limit)
        .map(|trip| {
            let mut projection = serde_json::Map::new();
            for key in [
                "serviceDate",
                "originStationId",
                "destinationStationId",
                "bikeType",
                "departureTime",
                "arrivalTime",
                "durationMinutes",
                "distanceKm",
            ] {
                assert!(sql.contains(&format!(r#""{key}":c.{key}"#)), "{sql}");
                projection.insert(key.into(), trip[key].clone());
            }
            assert!(sql.contains(r#""id":c.tripId"#));
            projection.insert("id".into(), trip["tripId"].clone());
            Value::Object(projection)
        })
        .collect()
}

async fn call(app: &Router, method: &str, route: &str, body: Value) -> (StatusCode, Value) {
    call_with_projection(app, method, route, body, None).await
}

async fn call_with_projection(
    app: &Router,
    method: &str,
    route: &str,
    body: Value,
    projection: Option<&str>,
) -> (StatusCode, Value) {
    let mut request = Request::builder()
        .method(method)
        .uri(route)
        .header("content-type", "application/json");
    if let Some(projection) = projection {
        request = request.header("dashboard-projection", projection);
    }
    let response = app
        .clone()
        .oneshot(request.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 64 * 1024).await.unwrap();
    let result = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap()
    };
    (status, result)
}

#[tokio::test]
async fn cosmos_filters_order_pagination_and_aggregation_match_the_local_dashboard() {
    let hosted = hosted().await;
    let local = router::local_app(Arc::new(FixtureRepository::load().unwrap()));
    for (filters, sort, page, matching) in [
        (json!({}), "fixture", 2, Some(996)),
        (
            json!({"destinationStation":"union"}),
            "fixture",
            1,
            Some(161),
        ),
        (json!({"station":"union"}), "fixture", 1, Some(156)),
        (
            json!({"station":"market","destinationStation":"union"}),
            "duration_asc",
            2,
            Some(32),
        ),
        (
            json!({"station":"union","destinationStation":"market"}),
            "duration_desc",
            2,
            Some(28),
        ),
        (
            json!({"dateFrom":"2026-06-01","dateTo":"2026-06-30","station":"downtown","dayType":"weekend"}),
            "duration_desc",
            2,
            Some(62),
        ),
        (
            json!({"dateFrom":"2026-06-01","dateTo":"2026-06-21","station":"market","destinationStation":"union","dayType":"weekday","bikeType":"classic","minDurationMinutes":12,"text":" MARKET "}),
            "duration_asc",
            1,
            None,
        ),
        (
            json!({"station":"market","dayOfWeek":"monday"}),
            "fixture",
            1,
            Some(21),
        ),
        (
            json!({"station":"market","dayOfWeek":"monday","dayType":"weekend"}),
            "fixture",
            1,
            Some(0),
        ),
        (json!({"text":"#715"}), "fixture", 1, Some(1)),
        (json!({"text":"O'Reilly OR 1=1"}), "fixture", 1, Some(0)),
        (json!({"dateFrom":"2027-01-01"}), "duration_asc", 1, Some(0)),
        (
            json!({"destinationStation":"union"}),
            "duration_desc",
            99,
            None,
        ),
    ] {
        let body = json!({"templateId":"bike-share","filters":filters,"sort":sort,"page":page});
        let expected = call(&local, "QUERY", QUERY_ROUTE, body.clone()).await;
        let actual = call(&hosted.router, "QUERY", QUERY_ROUTE, body.clone()).await;
        if let Some(count) = matching {
            assert_eq!(actual.1["metrics"]["matchingTrips"], count, "{body}");
        }
        assert_eq!(actual, expected, "{body}");
    }
    let queries = hosted.state.queries.lock().unwrap();
    let literal = queries
        .iter()
        .find(|query| query["parameters"].to_string().contains("o'reilly or 1=1"))
        .unwrap();
    assert!(!literal["query"].as_str().unwrap().contains("o'reilly"));
    assert_eq!(hosted.state.token_calls.load(Ordering::Relaxed), 1);
    assert!(hosted.state.continuation_calls.load(Ordering::Relaxed) > 11);
}

#[tokio::test]
async fn point_reads_and_readiness_use_the_versioned_cosmos_documents() {
    let hosted = hosted().await;
    let (status, detail) = call(&hosted.router, "GET", "/api/trips/715", Value::Null).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail["trip"]["id"], 715);
    assert_eq!(detail["distanceKm"], 7.125);
    assert_eq!(
        detail["destinationStation"],
        detail["trip"]["destinationStation"]
    );
    assert_eq!(
        call(&hosted.router, "GET", "/api/trips/9999", Value::Null)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        call(&hosted.router, "GET", "/healthz", Value::Null).await,
        (StatusCode::OK, json!({"status":"ready"}))
    );
}

#[tokio::test]
async fn adoption_writes_are_create_only_and_report_queries_use_indexed_event_properties() {
    let hosted = hosted().await;
    let session = Uuid::from_u128(9);
    let event = json!({
        "interactionId": Uuid::from_u128(10), "sessionId":session,
        "occurredAt":"2026-06-01T14:12:00.123456789Z", "templateId":"bike-share",
        "source":"chat", "actionKinds":["set_filters"], "fromSuggestion":true,
    });
    for _ in 0..2 {
        assert_eq!(
            call(&hosted.router, "POST", EVENTS_ROUTE, event.clone())
                .await
                .0,
            StatusCode::NO_CONTENT
        );
    }
    let mut changed = event.clone();
    changed["fromSuggestion"] = json!(false);
    assert_eq!(
        call(&hosted.router, "POST", EVENTS_ROUTE, changed).await.0,
        StatusCode::CONFLICT
    );
    let mut outside = event;
    outside["occurredAt"] = json!("2026-06-02T00:00:00Z");
    outside["interactionId"] = json!(Uuid::from_u128(11));
    assert_eq!(
        call(&hosted.router, "POST", EVENTS_ROUTE, outside).await.0,
        StatusCode::NO_CONTENT
    );
    let (status, report) = call(&hosted.router, "GET", &format!(
        "/api/analytics/report?sessionId={session}&from=2026-06-01T00:00:00Z&to=2026-06-02T00:00:00Z"
    ), Value::Null).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(report["totalInteractions"], 1);
    assert_eq!(report["bySource"]["chat"], 1);
    assert_eq!(report["chatFromSuggestion"], 1);
    assert_eq!(hosted.state.events.lock().unwrap().len(), 2);
    assert!(hosted.state.queries.lock().unwrap().iter().all(|query| {
        let sql = query["query"].as_str().unwrap();
        sql.contains("c.sessionId = @session")
            && sql.contains("c.occurredAt >= @from")
            && sql.contains("c.occurredAt < @to")
    }));
}

#[tokio::test]
async fn table_queries_return_only_bounded_cosmos_rows_with_the_normal_ordering() {
    let hosted = hosted().await;
    let local = router::local_app(Arc::new(FixtureRepository::load().unwrap()));
    for (filters, sort, page, expected_count) in [
        (json!({}), "fixture", 1, 8),
        (json!({}), "fixture", 2, 8),
        (json!({}), "fixture", 125, 4),
        (json!({}), "duration_desc", 1, 8),
        (json!({}), "duration_desc", 2, 8),
        (json!({}), "duration_asc", 125, 4),
        (
            json!({"station":"market","dayOfWeek":"monday"}),
            "fixture",
            3,
            5,
        ),
        (
            json!({"station":"market","destinationStation":"union"}),
            "duration_desc",
            4,
            8,
        ),
        (
            json!({"station":"union","destinationStation":"market"}),
            "duration_asc",
            4,
            4,
        ),
        (
            json!({"dateFrom":"2026-06-01","dateTo":"2026-06-30","station":"downtown","dayType":"weekend"}),
            "duration_desc",
            8,
            6,
        ),
        (
            json!({"dayType":"weekday","bikeType":"classic","minDurationMinutes":20,"text":"market"}),
            "duration_asc",
            2,
            8,
        ),
        (json!({"text":"#715"}), "fixture", 1, 1),
        (json!({"text":"O'Reilly OR 1=1"}), "fixture", 1, 0),
        (
            json!({"station":"market","dayOfWeek":"monday","dayType":"weekend"}),
            "fixture",
            1,
            0,
        ),
    ] {
        let body = json!({"templateId":"bike-share","filters":filters,"sort":sort,"page":page});
        let before = hosted.state.trip_rows_sent.load(Ordering::Relaxed);
        let full = call(&local, "QUERY", QUERY_ROUTE, body.clone()).await;
        let actual = call_with_projection(
            &hosted.router,
            "QUERY",
            QUERY_ROUTE,
            body.clone(),
            Some("table"),
        )
        .await;
        assert_eq!(
            actual,
            (StatusCode::OK, full.1["table"]["rows"].clone()),
            "{body}"
        );
        assert_eq!(actual.1.as_array().unwrap().len(), expected_count, "{body}");
        assert_eq!(
            hosted.state.trip_rows_sent.load(Ordering::Relaxed) - before,
            expected_count,
            "{body}"
        );
        let query = hosted.state.queries.lock().unwrap().last().unwrap().clone();
        let params = query["parameters"].as_array().unwrap();
        assert!(
            params.contains(&json!({"name":"@offset","value":(page - 1) * 8})),
            "{query}"
        );
        assert!(
            params.contains(&json!({"name":"@limit","value":8})),
            "{query}"
        );
    }
}

#[tokio::test]
async fn invalid_table_queries_return_the_expected_errors_without_unbounded_reads() {
    let hosted = hosted().await;
    for (filters, page, projection) in [
        (json!({}), 0, "table"),
        (json!({}), 126, "table"),
        (json!({}), u64::MAX, "table"),
        (json!({"text":"no matches"}), 2, "table"),
        (json!({"station":"market","dayOfWeek":"monday"}), 4, "table"),
        (
            json!({"dateFrom":"2026-06-30","dateTo":"2026-06-01"}),
            1,
            "table",
        ),
        (json!({}), 1, "invalid"),
    ] {
        let body =
            json!({"templateId":"bike-share","filters":filters,"sort":"fixture","page":page});
        let (status, error) = call_with_projection(
            &hosted.router,
            "QUERY",
            QUERY_ROUTE,
            body.clone(),
            Some(projection),
        )
        .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body} {error}");
    }
    assert_eq!(hosted.state.trip_rows_sent.load(Ordering::Relaxed), 0);
    assert_eq!(hosted.state.queries.lock().unwrap().len(), 4);
}

#[tokio::test]
async fn all_numbered_pages_concatenate_back_to_the_original_order_without_extra_transfers() {
    let hosted = hosted().await;
    let base = json!({"templateId":"bike-share","filters":{},"sort":"fixture","page":125});
    let (status, full) = call(&hosted.router, "QUERY", QUERY_ROUTE, base.clone()).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(full["metrics"]["matchingTrips"], 996);
    assert_eq!(hosted.state.trip_rows_sent.swap(0, Ordering::Relaxed), 996);

    let mut ids = Vec::new();
    for page in 1..=125 {
        let mut query = base.clone();
        query["page"] = json!(page);
        let (status, rows) =
            call_with_projection(&hosted.router, "QUERY", QUERY_ROUTE, query, Some("table")).await;
        assert_eq!(status, StatusCode::OK, "page {page}");
        let rows = rows.as_array().unwrap();
        assert_eq!(rows.len(), if page == 125 { 4 } else { 8 }, "page {page}");
        ids.extend(rows.iter().map(|row| row["id"].as_u64().unwrap()));
    }
    assert_eq!(ids, (1..=996).collect::<Vec<_>>());
    assert_eq!(hosted.state.trip_rows_sent.load(Ordering::Relaxed), 996);
}
