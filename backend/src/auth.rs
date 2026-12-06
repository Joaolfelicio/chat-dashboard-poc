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

#[derive(Clone)]
pub struct OwnerAccess {
    tenant_id: Uuid,
    owner_id: Uuid,
    smoke_id: Uuid,
}

impl OwnerAccess {
    pub fn new(tenant_id: Uuid, owner_id: Uuid, smoke_id: Uuid) -> Result<Self, &'static str> {
        if tenant_id.is_nil() || owner_id.is_nil() || smoke_id.is_nil() || owner_id == smoke_id {
            return Err("Configure a tenant and distinct owner and smoke object IDs");
        }
        Ok(Self {
            tenant_id,
            owner_id,
            smoke_id,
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

    fn has_smoke_role(&self) -> bool {
        self.claims.iter().any(|claim| {
            matches!(
                claim.typ.as_str(),
                "roles" | "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"
            ) && claim.val == SMOKE_ROLE
        })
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
        && principal.has_smoke_role()
        && method.as_str() == "QUERY"
        && path == "/api/dashboard";

    if tenant == Some(access.tenant_id) && (owner || smoke) {
        Ok(next.run(request).await)
    } else {
        Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "forbidden",
            "This account does not have access.",
        ))
    }
}
