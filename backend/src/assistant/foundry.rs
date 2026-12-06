use std::{
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};

use axum::http::StatusCode;
use reqwest::{Client, Url, redirect::Policy};
use serde_json::Value;

use crate::{cosmos::ManagedIdentity, error::ApiError};

use super::{TokenUsage, actions::Interpretation};

pub(super) struct FoundryClient {
    endpoint: Url,
    client: Client,
    credential: Credential,
    remaining_requests: Option<AtomicUsize>,
    pub(super) deployment: String,
}

enum Credential {
    Eval(String),
    Managed(Arc<ManagedIdentity>),
}

impl FoundryClient {
    pub(super) fn new(
        endpoint: &str,
        deployment: String,
        token: String,
        max_requests: usize,
    ) -> Result<Self, &'static str> {
        if token.trim().is_empty() || max_requests == 0 {
            return Err("Foundry eval needs an Entra token and a positive request limit");
        }
        Self::configured(
            endpoint,
            deployment,
            Credential::Eval(token),
            Some(AtomicUsize::new(max_requests)),
        )
    }

    pub(super) fn hosted(
        endpoint: &str,
        deployment: String,
        identity: Arc<ManagedIdentity>,
    ) -> Result<Self, &'static str> {
        Self::configured(endpoint, deployment, Credential::Managed(identity), None)
    }

    fn configured(
        endpoint: &str,
        deployment: String,
        credential: Credential,
        remaining_requests: Option<AtomicUsize>,
    ) -> Result<Self, &'static str> {
        let endpoint = Url::parse(endpoint).map_err(|_| "Invalid Foundry resource URL")?;
        let allowed = endpoint.host_str().is_some_and(|host| {
            [
                ".services.ai.azure.com",
                ".cognitiveservices.azure.com",
                ".openai.azure.com",
            ]
            .iter()
            .any(|suffix| host.ends_with(suffix))
        });
        if !allowed
            || endpoint.scheme() != "https"
            || endpoint.port().is_some()
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
            || endpoint.query().is_some()
            || endpoint.fragment().is_some()
            || endpoint.path() != "/"
        {
            return Err("Use the HTTPS root URL of an Azure Foundry resource");
        }
        if deployment.trim().is_empty() {
            return Err("Foundry needs a deployment name");
        }
        let client = Client::builder()
            .https_only(true)
            .redirect(Policy::none())
            .timeout(Duration::from_secs(8))
            .build()
            .map_err(|_| "Could not initialize Foundry HTTPS client")?;
        Ok(Self {
            endpoint,
            client,
            credential,
            remaining_requests,
            deployment,
        })
    }

    pub(super) async fn post(&self, path: &str, payload: &Value) -> Result<Value, ApiError> {
        if let Some(remaining_requests) = &self.remaining_requests {
            remaining_requests
                .try_update(Ordering::AcqRel, Ordering::Acquire, |left| {
                    left.checked_sub(1)
                })
                .map_err(|_| {
                    ApiError::new(
                        StatusCode::SERVICE_UNAVAILABLE,
                        "eval_call_limit",
                        "The configured evaluation request limit was reached.",
                    )
                })?;
        }
        let token = match &self.credential {
            Credential::Eval(token) => token.clone(),
            Credential::Managed(identity) => {
                identity
                    .access_token("https://cognitiveservices.azure.com/")
                    .await?
            }
        };
        let url = self.endpoint.join(path).map_err(|_| invalid_output())?;
        let mut response = self
            .client
            .post(url)
            .bearer_auth(token)
            .json(payload)
            .send()
            .await
            .map_err(transport_error)?;
        if !response.status().is_success() {
            return Err(provider_status(response.status().as_u16()));
        }
        const MAX_BYTES: usize = 1024 * 1024;
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(transport_error)? {
            if chunk.len() > MAX_BYTES - body.len() {
                return Err(invalid_output());
            }
            body.extend_from_slice(&chunk);
        }
        serde_json::from_slice(&body).map_err(|_| invalid_output())
    }
}

fn transport_error(error: reqwest::Error) -> ApiError {
    if error.is_timeout() {
        ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "provider_timeout",
            "Foundry inference timed out.",
        )
    } else {
        ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "provider_unreachable",
            "Foundry inference could not be reached.",
        )
    }
}

fn provider_status(status: u16) -> ApiError {
    let code = match status {
        400 | 422 => "provider_request_rejected",
        401 => "provider_unauthenticated",
        403 => "provider_forbidden",
        404 => "provider_deployment_missing",
        429 => "provider_rate_limited",
        _ => "provider_failure",
    };
    ApiError::new(
        StatusCode::SERVICE_UNAVAILABLE,
        code,
        "Foundry could not complete the inference request.",
    )
}

pub(super) fn invalid_output() -> ApiError {
    ApiError::new(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_output",
        "Foundry returned an invalid dashboard interpretation.",
    )
}

pub(super) fn usage(payload: &Value) -> Option<TokenUsage> {
    let usage = payload.get("usage")?;
    let token_count = |primary: &str, alternate: &str| {
        usage
            .get(primary)
            .or_else(|| usage.get(alternate))?
            .as_u64()
    };
    Some(TokenUsage {
        input_tokens: token_count("input_tokens", "prompt_tokens")?,
        output_tokens: token_count("output_tokens", "completion_tokens")?,
    })
}

pub(super) fn clarify() -> Interpretation {
    Interpretation::Clarify {
        message: "Which dashboard change and exact values should I use?".into(),
    }
}

pub(super) fn unsupported() -> Interpretation {
    Interpretation::Unsupported {
        message:
            "I can help with bike-share filters, sorting, pages, the trend chart, and trip details."
                .into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transport_errors_are_classified_without_provider_text() {
        assert_eq!(provider_status(401).code(), "provider_unauthenticated");
        assert_eq!(provider_status(429).code(), "provider_rate_limited");
        assert_eq!(provider_status(500).code(), "provider_failure");
    }

    #[test]
    fn credentials_can_only_go_to_an_azure_resource_root() {
        for root in [
            "http://test.services.ai.azure.com",
            "https://test.services.ai.azure.com.bad.invalid",
            "https://user@test.services.ai.azure.com",
            "https://test.openai.azure.com/openai",
        ] {
            assert!(FoundryClient::new(root, "candidate".into(), "test".into(), 1).is_err());
        }
    }
}
