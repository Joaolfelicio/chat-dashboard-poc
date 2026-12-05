pub mod actions;
mod stub;

use serde::Deserialize;

use crate::{
    domain::{DashboardQuery, TrendMode},
    error::ApiError,
};

use self::actions::{Interpretation, validate};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    User,
    Assistant,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Message {
    pub role: Role,
    pub text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DashboardContext {
    pub query: DashboardQuery,
    pub trend_mode: TrendMode,
    #[serde(deserialize_with = "Option::deserialize")]
    pub selected_trip_id: Option<u32>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InterpretRequest {
    pub message: String,
    pub recent_messages: Vec<Message>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub dashboard: Option<DashboardContext>,
}

pub trait AssistantProvider: Send + Sync {
    fn interpret(&self, input: &InterpretRequest) -> Interpretation;
}

pub use stub::Stub;

pub fn interpret(
    provider: &dyn AssistantProvider,
    mut input: InterpretRequest,
) -> Result<Interpretation, ApiError> {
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
        if dashboard.selected_trip_id == Some(0) {
            return Err(ApiError::invalid("Trip ID must be positive."));
        }
    }
    let output = provider.interpret(&input);
    validate(
        &output,
        input.dashboard.as_ref().map(|dashboard| &dashboard.query),
    )?;
    Ok(output)
}
