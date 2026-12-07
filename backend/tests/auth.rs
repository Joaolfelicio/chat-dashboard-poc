use std::sync::Arc;

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
    routing::get,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use chat_dashboard::{auth::OwnerAccess, router, trips::fixture::FixtureRepository};
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

const TENANT: Uuid = Uuid::from_u128(1);
const OWNER: Uuid = Uuid::from_u128(2);
const SMOKE: Uuid = Uuid::from_u128(3);
const OTHER: Uuid = Uuid::from_u128(4);
const BENCHMARK: Uuid = Uuid::from_u128(5);
const BENCHMARK_HOST: &str = "pilot---r2-1.centralus.azurecontainerapps.io";
const BENCHMARK_ROLE: &str = "Dashboard.Benchmark.Run";

fn hosted() -> Router {
    let app = router::local_app(Arc::new(FixtureRepository::load().unwrap()))
        .route("/private-page", get(|| async { "private" }));
    OwnerAccess::new(TENANT, OWNER, SMOKE, BENCHMARK, BENCHMARK_HOST.into())
        .unwrap()
        .protect(app)
}

fn principal(tenant: Uuid, object: Uuid, role: Option<&str>) -> String {
    let mut claims = vec![
        json!({"typ":"http://schemas.microsoft.com/identity/claims/tenantid","val":tenant}),
        json!({"typ":"http://schemas.microsoft.com/identity/claims/objectidentifier","val":object}),
        json!({"typ":"preferred_username","val":"owner@example.test"}),
    ];
    if let Some(role) = role {
        claims.push(json!({"typ":"http://schemas.microsoft.com/ws/2008/06/identity/claims/role","val":role}));
    }
    STANDARD.encode(json!({"auth_typ":"aad","claims":claims}).to_string())
}

async fn request(
    app: &Router,
    method: &str,
    path: &str,
    identities: &[&str],
) -> axum::response::Response {
    let mut request = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    for identity in identities {
        request = request.header("x-ms-client-principal", *identity);
    }
    app.clone()
        .oneshot(
            request
                .body(Body::from(
                    r#"{"templateId":"bike-share","filters":{},"sort":"fixture","page":1}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap()
}

#[tokio::test]
async fn owner_matches_the_immutable_tenant_and_object_ids() {
    let app = hosted();
    for (headers, status) in [
        (vec![principal(TENANT, OWNER, None)], StatusCode::OK),
        (vec![principal(TENANT, OTHER, None)], StatusCode::FORBIDDEN),
        (vec![principal(OTHER, OWNER, None)], StatusCode::FORBIDDEN),
        (vec![], StatusCode::UNAUTHORIZED),
        (vec!["malformed".into()], StatusCode::UNAUTHORIZED),
        (
            vec![
                principal(TENANT, OWNER, None),
                principal(TENANT, OTHER, None),
            ],
            StatusCode::UNAUTHORIZED,
        ),
    ] {
        let headers: Vec<_> = headers.iter().map(String::as_str).collect();
        assert_eq!(
            request(&app, "GET", "/private-page", &headers)
                .await
                .status(),
            status
        );
    }
}

#[tokio::test]
async fn authorized_smoke_identity_can_only_query_the_dashboard() {
    let app = hosted();
    let smoke = principal(TENANT, SMOKE, Some("Dashboard.Smoke.Read"));
    for (method, path, status) in [
        ("QUERY", "/api/dashboard", StatusCode::OK),
        ("POST", "/api/dashboard", StatusCode::FORBIDDEN),
        ("GET", "/api/trips/715", StatusCode::FORBIDDEN),
        ("POST", "/api/assistant/interpret", StatusCode::FORBIDDEN),
        ("POST", "/api/analytics/interactions", StatusCode::FORBIDDEN),
        ("GET", "/api/analytics/report", StatusCode::FORBIDDEN),
        ("GET", "/", StatusCode::FORBIDDEN),
        ("GET", "/assets/main.js", StatusCode::FORBIDDEN),
    ] {
        assert_eq!(
            request(&app, method, path, &[&smoke]).await.status(),
            status,
            "{method} {path}"
        );
    }
    for identity in [
        principal(TENANT, SMOKE, None),
        principal(TENANT, OTHER, Some("Dashboard.Smoke.Read")),
        principal(OTHER, SMOKE, Some("Dashboard.Smoke.Read")),
    ] {
        assert_eq!(
            request(&app, "QUERY", "/api/dashboard", &[&identity])
                .await
                .status(),
            StatusCode::FORBIDDEN
        );
    }
}

#[tokio::test]
async fn benchmark_is_bound_to_the_labelled_host_and_restricted_to_browser_workflows() {
    let app = hosted();
    let benchmark = principal(TENANT, BENCHMARK, Some(BENCHMARK_ROLE));
    for (method, path, status) in [
        ("QUERY", "/api/dashboard", StatusCode::OK),
        (
            "POST",
            "/api/assistant/interpret",
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        ("GET", "/api/trips/715", StatusCode::OK),
        ("GET", "/assets/missing.js", StatusCode::NOT_FOUND),
        ("GET", "/private-page", StatusCode::FORBIDDEN),
        ("POST", "/api/analytics/interactions", StatusCode::FORBIDDEN),
        ("GET", "/api/analytics/report", StatusCode::FORBIDDEN),
        ("GET", "/api/trips/715/extra", StatusCode::FORBIDDEN),
        ("POST", "/api/dashboard", StatusCode::FORBIDDEN),
    ] {
        assert_eq!(
            request(
                &app,
                method,
                &format!("https://{BENCHMARK_HOST}{path}"),
                &[&benchmark]
            )
            .await
            .status(),
            status,
            "{method} {path}"
        );
    }
    for identity in [
        principal(TENANT, BENCHMARK, None),
        principal(TENANT, OTHER, Some(BENCHMARK_ROLE)),
        principal(OTHER, BENCHMARK, Some(BENCHMARK_ROLE)),
    ] {
        let url = format!("https://{BENCHMARK_HOST}/api/dashboard");
        assert_eq!(
            request(&app, "QUERY", &url, &[&identity]).await.status(),
            StatusCode::FORBIDDEN
        );
    }
    let default_url = "https://pilot.centralus.azurecontainerapps.io/api/dashboard";
    assert_eq!(
        request(&app, "QUERY", default_url, &[&benchmark])
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn anonymous_readiness_is_minimal_and_other_routes_require_sign_in() {
    let app = hosted();
    let ready = request(&app, "GET", "/healthz", &[]).await;
    assert_eq!(ready.status(), StatusCode::OK);
    let payload = to_bytes(ready.into_body(), 1024).await.unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&payload).unwrap(),
        json!({"status":"ready"})
    );
    for (method, path) in [
        ("POST", "/healthz"),
        ("GET", "/healthz/"),
        ("GET", "/"),
        ("QUERY", "/api/dashboard"),
    ] {
        assert_eq!(
            request(&app, method, path, &[]).await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    assert!(OwnerAccess::new(TENANT, OWNER, OWNER, BENCHMARK, BENCHMARK_HOST.into()).is_err());
}
