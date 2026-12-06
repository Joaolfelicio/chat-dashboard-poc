pub mod actions;
pub mod config;
mod decision;
mod foundry;
pub mod read_only;
mod structured;
mod stub;

use std::{future::Future, pin::Pin};

use serde::{Deserialize, Serialize};

use crate::{
    domain::{DashboardQuery, TrendMode},
    error::ApiError,
};

use self::actions::{Interpretation, validate};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    User,
    Assistant,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Message {
    pub role: Role,
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DashboardContext {
    pub query: DashboardQuery,
    pub trend_mode: TrendMode,
    #[serde(deserialize_with = "Option::deserialize")]
    pub selected_trip_id: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_opened_trip_id: Option<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ranked_trip_ids: Vec<u32>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InterpretRequest {
    pub message: String,
    pub recent_messages: Vec<Message>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub dashboard: Option<DashboardContext>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum AssistantSource {
    RustRule,
    RustParser,
    Decision,
    StructuredModel,
}

pub struct ProviderOutput {
    pub source: AssistantSource,
    pub interpretation: Interpretation,
    pub usage: Option<TokenUsage>,
}

pub type ProviderFuture<'a> =
    Pin<Box<dyn Future<Output = Result<ProviderOutput, ApiError>> + Send + 'a>>;

pub trait AssistantProvider: Send + Sync {
    fn interpret<'a>(&'a self, input: &'a InterpretRequest) -> ProviderFuture<'a>;
}

pub use stub::Stub;

pub(crate) fn decision_local_resolution(input: &InterpretRequest) -> Option<Interpretation> {
    input
        .dashboard
        .as_ref()
        .and_then(|dashboard| stub::resolve_locally(&input.message, dashboard))
}

pub(crate) fn decision_offers_actions(
    input: &InterpretRequest,
    expected: &[actions::Action],
) -> bool {
    decision::offers_actions(input, expected)
}

pub async fn interpret(
    provider: &dyn AssistantProvider,
    mut input: InterpretRequest,
) -> Result<ProviderOutput, ApiError> {
    let valid_text = |message: &str| !message.trim().is_empty() && message.chars().count() <= 2000;
    if !valid_text(&input.message)
        || input.recent_messages.len() > 4
        || input
            .recent_messages
            .iter()
            .any(|message| !valid_text(&message.text))
    {
        return Err(ApiError::invalid(
            "Send a message of 1–2000 characters and up to four recent messages.",
        ));
    }
    if let Some(dashboard) = &mut input.dashboard {
        dashboard.query.normalize()?;
        if dashboard.selected_trip_id == Some(0) || dashboard.last_opened_trip_id == Some(0) {
            return Err(ApiError::invalid("Trip ID must be positive."));
        }
    }
    if input.dashboard.as_ref().is_some_and(|view| {
        view.ranked_trip_ids.len() > read_only::MAX_RANKED_TRIPS
            || view.ranked_trip_ids.contains(&0)
    }) {
        return Err(ApiError::invalid(
            "Ranked trips must contain up to eight positive trip IDs.",
        ));
    }
    let output = match decision_local_resolution(&input) {
        Some(interpretation) => ProviderOutput {
            source: AssistantSource::RustRule,
            interpretation,
            usage: None,
        },
        None => provider.interpret(&input).await?,
    };
    if read_only::parse(&input.message).is_some()
        && matches!(&output.interpretation, Interpretation::Actions { actions }
            if !matches!(actions.as_slice(), [actions::Action::ReadDashboard { .. }]))
    {
        return Ok(ProviderOutput {
            interpretation: Interpretation::Unsupported {
                message: "I couldn’t turn that question into a read-only trip query.".into(),
            },
            ..output
        });
    }
    validate(
        &output.interpretation,
        input.dashboard.as_ref().map(|dashboard| &dashboard.query),
    )?;
    Ok(output)
}
