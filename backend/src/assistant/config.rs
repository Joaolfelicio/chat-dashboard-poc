use std::{env, sync::Arc};

use super::{
    AssistantProvider, Stub, decision::Decision, foundry::FoundryClient, structured::Structured,
};
use crate::{cosmos::ManagedIdentity, eval::TokenRates};

pub struct ProviderConfig {
    pub name: String,
    pub deployment: String,
    pub provider: Arc<dyn AssistantProvider>,
    pub rates: Option<TokenRates>,
}

impl ProviderConfig {
    pub fn hosted_decision(
        identity: Arc<ManagedIdentity>,
    ) -> Result<Arc<dyn AssistantProvider>, String> {
        let client = FoundryClient::hosted(
            &value("FOUNDRY_ENDPOINT")?,
            value("FOUNDRY_DEPLOYMENT")?,
            identity,
        )?;
        Ok(Arc::new(Decision(client)))
    }

    pub fn from_environment() -> Result<Self, String> {
        let name = env::var("ASSISTANT_PROVIDER").unwrap_or_else(|_| "stub".into());
        if name == "stub" {
            return Ok(Self {
                name,
                deployment: "local".into(),
                provider: Arc::new(Stub),
                rates: None,
            });
        }
        if !matches!(name.as_str(), "decision" | "structured") {
            return Err("ASSISTANT_PROVIDER must be stub, decision, or structured".into());
        }
        if value("FOUNDRY_PREFLIGHT")? != "verified" || rate("FOUNDRY_EVAL_MONTH_USD")? > 10.0 {
            return Err("Verify Foundry access, region, quota, data handling and the US$10 evaluation-month budget before enabling live calls".into());
        }
        let limit = value("FOUNDRY_MAX_REQUESTS")?
            .parse::<usize>()
            .map_err(|_| "Invalid FOUNDRY_MAX_REQUESTS")?;
        let deployment = value("FOUNDRY_DEPLOYMENT")?;
        let client = FoundryClient::new(
            &value("FOUNDRY_ENDPOINT")?,
            deployment.clone(),
            value("FOUNDRY_ENTRA_TOKEN")?,
            limit,
        )?;
        let provider: Arc<dyn AssistantProvider> = if name == "decision" {
            Arc::new(Decision(client))
        } else {
            Arc::new(Structured(client))
        };
        let rates = Some(TokenRates {
            input_per_million: rate("FOUNDRY_INPUT_USD_PER_MILLION")?,
            output_per_million: rate("FOUNDRY_OUTPUT_USD_PER_MILLION")?,
        });
        Ok(Self {
            name,
            deployment,
            provider,
            rates,
        })
    }
}

fn value(name: &str) -> Result<String, String> {
    env::var(name).map_err(|_| format!("Missing environment variable {name}"))
}

fn rate(name: &str) -> Result<f64, String> {
    value(name)?
        .parse::<f64>()
        .ok()
        .filter(|rate| rate.is_finite() && *rate >= 0.0)
        .ok_or_else(|| format!("Invalid nonnegative amount in {name}"))
}
