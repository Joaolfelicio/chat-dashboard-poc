//! Cosmos DB NoSQL data-plane requests authenticated with Container Apps managed identity.

use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::Duration,
};

use chrono::Utc;
use reqwest::{Client, Method, RequestBuilder, Response, StatusCode, Url, header};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::error::ApiError;

const COSMOS_RESOURCE: &str = "https://cosmos.azure.com/";
const API_VERSION: &str = "2018-12-31";

#[derive(Clone)]
pub struct CosmosClient {
    client: Client,
    endpoint: Url,
    credential: Credential,
}

#[derive(Clone)]
enum Credential {
    Managed(Arc<ManagedIdentity>),
    Cli(header::HeaderValue),
}

pub struct ManagedIdentity {
    client: Client,
    endpoint: Url,
    header: header::HeaderValue,
    client_id: Uuid,
    cached: Mutex<HashMap<&'static str, AccessToken>>,
}

#[derive(Deserialize)]
struct AccessToken {
    access_token: String,
    expires_on: String,
}

impl ManagedIdentity {
    pub fn new(endpoint: Url, header: &str, client_id: Uuid) -> Result<Self, &'static str> {
        if !matches!(endpoint.scheme(), "http" | "https")
            || endpoint.host().is_none()
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
            || endpoint.fragment().is_some()
            || client_id.is_nil()
            || header.is_empty()
        {
            return Err("Invalid Container Apps managed identity configuration");
        }
        let mut header = header::HeaderValue::from_str(header)
            .map_err(|_| "Invalid Container Apps managed identity header")?;
        header.set_sensitive(true);
        let client = Client::builder()
            .timeout(Duration::from_secs(3))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| "Could not initialize the managed identity client")?;
        Ok(Self {
            client,
            endpoint,
            header,
            client_id,
            cached: Mutex::new(HashMap::new()),
        })
    }

    pub(crate) async fn access_token(&self, resource: &'static str) -> Result<String, ApiError> {
        let mut cached = self.cached.lock().await;
        if cached.get(resource).is_none_or(|token| !token.usable()) {
            let token = self
                .client
                .get(self.endpoint.clone())
                .header("x-identity-header", self.header.clone())
                .query(&[
                    ("api-version", "2019-08-01"),
                    ("resource", resource),
                    ("client_id", &self.client_id.to_string()),
                ])
                .send()
                .await
                .and_then(Response::error_for_status)
                .map_err(|_| ApiError::unavailable())?
                .json::<AccessToken>()
                .await
                .map_err(|_| ApiError::unavailable())?;
            if !token.usable() {
                return Err(ApiError::unavailable());
            }
            cached.insert(resource, token);
        }
        cached
            .get(resource)
            .map(|token| token.access_token.clone())
            .ok_or_else(ApiError::unavailable)
    }
}

fn authorization(token: &str) -> Result<header::HeaderValue, ApiError> {
    let value = format!("type=aad&ver=1.0&sig={token}");
    let encoded: String = url::form_urlencoded::byte_serialize(value.as_bytes()).collect();
    let mut header =
        header::HeaderValue::from_str(&encoded).map_err(|_| ApiError::unavailable())?;
    header.set_sensitive(true);
    Ok(header)
}

impl AccessToken {
    fn usable(&self) -> bool {
        !self.access_token.is_empty()
            && self
                .expires_on
                .parse::<i64>()
                .is_ok_and(|expiry| expiry > Utc::now().timestamp() + 60)
    }
}

#[derive(Serialize)]
pub(crate) struct SqlQuery {
    query: String,
    parameters: Vec<Parameter>,
}

#[derive(Serialize)]
struct Parameter {
    name: &'static str,
    value: Value,
}

impl SqlQuery {
    pub(crate) fn new(query: impl Into<String>) -> Self {
        Self {
            query: query.into(),
            parameters: Vec::new(),
        }
    }

    pub(crate) fn bind(mut self, name: &'static str, value: impl Serialize) -> Self {
        self.parameters.push(Parameter {
            name,
            value: json!(value),
        });
        self
    }

    pub(crate) fn filter(&mut self, predicate: &str, name: &'static str, value: impl Serialize) {
        self.query.push_str(" AND ");
        self.query.push_str(predicate);
        self.parameters.push(Parameter {
            name,
            value: json!(value),
        });
    }

    pub(crate) fn suffix(&mut self, sql: &str) {
        self.query.push_str(sql);
    }
}

#[derive(Deserialize)]
struct Page<T> {
    #[serde(rename = "Documents")]
    documents: Vec<T>,
}

impl CosmosClient {
    pub fn new(
        endpoint: Url,
        identity: impl Into<Arc<ManagedIdentity>>,
    ) -> Result<Self, &'static str> {
        let identity = identity.into();
        // Both endpoints must be local when using the HTTP wire-contract test server.
        let local =
            endpoint.scheme() == "http" && loopback(&endpoint) && loopback(&identity.endpoint);
        Self::with_credential(endpoint, Credential::Managed(identity), local)
    }

    /// Use a short-lived Entra token from the CLI session for one operator command.
    pub fn for_operator(endpoint: Url, token: &str) -> Result<Self, &'static str> {
        if token.trim().is_empty() {
            return Err("An Azure CLI Entra token is required");
        }
        let credential = authorization(token).map_err(|_| "Invalid Azure CLI Entra token")?;
        Self::with_credential(endpoint, Credential::Cli(credential), false)
    }

    fn with_credential(
        endpoint: Url,
        credential: Credential,
        local: bool,
    ) -> Result<Self, &'static str> {
        let azure = endpoint.scheme() == "https"
            && endpoint.port().is_none()
            && endpoint.domain().is_some_and(|host| {
                host.strip_suffix(".documents.azure.com")
                    .is_some_and(|name| !name.is_empty())
            });
        if !(azure || local)
            || endpoint.path() != "/"
            || endpoint.query().is_some()
            || endpoint.fragment().is_some()
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
        {
            return Err("Use an HTTPS Azure Cosmos DB account endpoint");
        }
        let client = Client::builder()
            .timeout(Duration::from_secs(8))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| "Could not configure the Cosmos DB HTTP client")?;
        Ok(Self {
            client,
            endpoint,
            credential,
        })
    }

    async fn request(
        &self,
        method: Method,
        database: &str,
        container: &str,
        partition: &str,
        document: Option<&str>,
    ) -> Result<RequestBuilder, ApiError> {
        let mut target = self.endpoint.clone();
        {
            let mut path = target
                .path_segments_mut()
                .map_err(|_| ApiError::unavailable())?;
            path.pop_if_empty()
                .extend(["dbs", database, "colls", container, "docs"]);
            if let Some(id) = document {
                path.push(id);
            }
        }
        let authorization = match &self.credential {
            Credential::Managed(identity) => {
                authorization(&identity.access_token(COSMOS_RESOURCE).await?)?
            }
            Credential::Cli(header) => header.clone(),
        };
        Ok(self
            .client
            .request(method, target)
            .header(header::AUTHORIZATION, authorization)
            .header(
                "x-ms-date",
                Utc::now().format("%a, %d %b %Y %H:%M:%S GMT").to_string(),
            )
            .header("x-ms-version", API_VERSION)
            .header(
                "x-ms-documentdb-partitionkey",
                json!([partition]).to_string(),
            ))
    }

    pub(crate) async fn query<T: DeserializeOwned>(
        &self,
        database: &str,
        container: &str,
        partition: &str,
        sql: &SqlQuery,
    ) -> Result<Vec<T>, ApiError> {
        let mut records = Vec::new();
        let mut continuation = None;
        let mut seen = HashSet::new();
        loop {
            let mut request = self
                .request(Method::POST, database, container, partition, None)
                .await?
                .header(header::CONTENT_TYPE, "application/query+json")
                .header("x-ms-documentdb-isquery", "True")
                .header("x-ms-max-item-count", "100")
                .json(sql);
            if let Some(token) = continuation {
                request = request.header("x-ms-continuation", token);
            }
            let response = send(request)
                .await?
                .error_for_status()
                .map_err(|_| ApiError::unavailable())?;
            continuation = response
                .headers()
                .get("x-ms-continuation")
                .filter(|value| !value.is_empty())
                .cloned();
            let page = response
                .json::<Page<T>>()
                .await
                .map_err(|_| ApiError::unavailable())?;
            records.extend(page.documents);
            let Some(token) = &continuation else {
                return Ok(records);
            };
            if seen.len() == 1024 || !seen.insert(token.clone()) {
                return Err(ApiError::unavailable());
            }
        }
    }

    pub(crate) async fn read<T: DeserializeOwned>(
        &self,
        database: &str,
        container: &str,
        partition: &str,
        document: &str,
    ) -> Result<Option<T>, ApiError> {
        let request = self
            .request(Method::GET, database, container, partition, Some(document))
            .await?;
        let response = send(request).await?;
        if response.status() == StatusCode::NOT_FOUND {
            return Ok(None);
        }
        response
            .error_for_status()
            .map_err(|_| ApiError::unavailable())?
            .json()
            .await
            .map(Some)
            .map_err(|_| ApiError::unavailable())
    }

    pub(crate) async fn create(
        &self,
        database: &str,
        container: &str,
        partition: &str,
        document: &Value,
    ) -> Result<bool, ApiError> {
        let request = self
            .request(Method::POST, database, container, partition, None)
            .await?
            .json(document);
        let response = send(request).await?;
        match response.status() {
            StatusCode::CREATED => Ok(true),
            StatusCode::CONFLICT => Ok(false),
            _ => Err(ApiError::unavailable()),
        }
    }
}

// Replay only requests Azure explicitly rejected for exceeding the provisioned RU/s.
async fn send(request: RequestBuilder) -> Result<Response, ApiError> {
    for attempt in 0..=5 {
        let current = request.try_clone().ok_or_else(ApiError::unavailable)?;
        let response = current.send().await.map_err(|_| ApiError::unavailable())?;
        if response.status() != StatusCode::TOO_MANY_REQUESTS || attempt == 5 {
            return Ok(response);
        }
        let delay = response
            .headers()
            .get("x-ms-retry-after-ms")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok())
            .unwrap_or(100 * (1 << attempt));
        tokio::time::sleep(Duration::from_millis(delay.clamp(25, 2000))).await;
    }
    Err(ApiError::unavailable())
}

fn loopback(endpoint: &Url) -> bool {
    endpoint.host().is_some_and(|host| match host {
        url::Host::Domain(name) => name == "localhost",
        url::Host::Ipv4(address) => address.is_loopback(),
        url::Host::Ipv6(address) => address.is_loopback(),
    })
}
