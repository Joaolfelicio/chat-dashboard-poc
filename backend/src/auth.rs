//! Authorization for the hosted router behind Azure Container Apps Entra authentication.
//! Enable this layer only behind the managed ingress, which validates tokens and injects
//! the principal header. The release must expose the container only through that ingress.

use axum::{
    Router,
    extract::{Request, State},
    http::{HeaderMap, Method, StatusCode},
    middleware::{self, Next},
    response::Response,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use uuid::Uuid;

use crate::error::ApiError;

const PRINCIPAL_HEADER: &str = "x-ms-client-principal";
const SMOKE_ROLE: &str = "Dashboard.Smoke.Read";
const BENCHMARK_ROLE: &str = "Dashboard.Benchmark.Run";

#[derive(Clone)]
pub struct OwnerAccess {
    tenant_id: Uuid,
    owner_id: Uuid,
    smoke_id: Uuid,
    benchmark_id: Uuid,
    benchmark_host: String,
}

impl OwnerAccess {
    pub fn new(
        tenant_id: Uuid,
        owner_id: Uuid,
        smoke_id: Uuid,
        benchmark_id: Uuid,
        benchmark_host: String,
    ) -> Result<Self, &'static str> {
        if [tenant_id, owner_id, smoke_id, benchmark_id]
            .iter()
            .any(Uuid::is_nil)
            || owner_id == smoke_id
            || owner_id == benchmark_id
            || smoke_id == benchmark_id
        {
            return Err("Configure a tenant and distinct owner, smoke, and benchmark object IDs");
        }
        if !benchmark_host.ends_with(".azurecontainerapps.io")
            || !benchmark_host.contains("---")
            || !benchmark_host.bytes().all(|byte| {
                byte.is_ascii_lowercase() || byte.is_ascii_digit() || b".-".contains(&byte)
            })
        {
            return Err("Configure the benchmark's labelled Azure Container Apps hostname");
        }
        Ok(Self {
            tenant_id,
            owner_id,
            smoke_id,
            benchmark_id,
            benchmark_host,
        })
    }

    pub fn protect(self, router: Router) -> Router {
        router.layer(middleware::from_fn_with_state(self, authorize))
    }
}

#[derive(Deserialize)]
struct Principal {
    auth_typ: String,
    claims: Vec<Claim>,
}

#[derive(Deserialize)]
struct Claim {
    typ: String,
    val: String,
}

impl Principal {
    fn from_headers(headers: &HeaderMap) -> Option<Self> {
        let mut values = headers.get_all(PRINCIPAL_HEADER).iter();
        let value = values.next()?;
        if values.next().is_some() || value.len() > 16 * 1024 {
            return None;
        }
        let bytes = STANDARD.decode(value.as_bytes()).ok()?;
        let principal: Self = serde_json::from_slice(&bytes).ok()?;
        (principal.auth_typ == "aad").then_some(principal)
    }

    fn object_id(&self, types: &[&str]) -> Option<Uuid> {
        let mut matching = self
            .claims
            .iter()
            .filter(|claim| types.contains(&claim.typ.as_str()));
        let claim = matching.next()?;
        if matching.next().is_some() {
            return None;
        }
        Uuid::parse_str(&claim.val).ok()
    }

    fn has_role(&self, role: &str) -> bool {
        self.claims.iter().any(|claim| {
            matches!(
                claim.typ.as_str(),
                "roles" | "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"
            ) && claim.val == role
        })
    }
}

fn benchmark_route(method: &Method, path: &str) -> bool {
    match (method.as_str(), path) {
        ("GET", "/") | ("QUERY", "/api/dashboard") | ("POST", "/api/assistant/interpret") => true,
        ("GET", _) => {
            path.strip_prefix("/assets/").is_some_and(|asset| {
                !asset.contains('/') && (asset.ends_with(".js") || asset.ends_with(".css"))
            }) || path
                .strip_prefix("/api/trips/")
                .is_some_and(|id| id.parse::<u32>().is_ok())
        }
        _ => false,
    }
}

async fn authorize(
    State(access): State<OwnerAccess>,
    request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let method = request.method();
    let path = request.uri().path();
    if method == Method::GET && path == "/healthz" {
        return Ok(next.run(request).await);
    }

    let principal = Principal::from_headers(request.headers()).ok_or_else(|| {
        ApiError::new(
            StatusCode::UNAUTHORIZED,
            "sign_in_required",
            "Sign in to continue.",
        )
    })?;
    let tenant = principal.object_id(&[
        "tid",
        "http://schemas.microsoft.com/identity/claims/tenantid",
    ]);
    let object = principal.object_id(&[
        "oid",
        "http://schemas.microsoft.com/identity/claims/objectidentifier",
    ]);
    let owner = object == Some(access.owner_id);
    let smoke = object == Some(access.smoke_id)
        && principal.has_role(SMOKE_ROLE)
        && method.as_str() == "QUERY"
        && path == "/api/dashboard";
    let benchmark = object == Some(access.benchmark_id)
        && principal.has_role(BENCHMARK_ROLE)
        && request
            .uri()
            .authority()
            .map(|authority| authority.as_str())
            .or_else(|| request.headers().get("host")?.to_str().ok())
            == Some(access.benchmark_host.as_str())
        && benchmark_route(method, path);

    if tenant == Some(access.tenant_id) && (owner || smoke || benchmark) {
        Ok(next.run(request).await)
    } else {
        Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "forbidden",
            "This account does not have access.",
        ))
    }
}
