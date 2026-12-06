pub mod cosmos;
pub mod memory;
pub mod report;

use std::collections::HashSet;

use axum::http::StatusCode;
use chrono::{DateTime, FixedOffset};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    assistant::actions::ActionKind, domain::TemplateId, error::ApiError, storage::RepositoryFuture,
};

pub trait AdoptionRepository: Send + Sync {
    fn record(&self, event: AdoptionEvent) -> RepositoryFuture<'_, ()>;
    fn report(&self, window: report::ReportWindow) -> RepositoryFuture<'_, report::AdoptionReport>;
}

fn event_conflict() -> ApiError {
    ApiError::new(
        StatusCode::CONFLICT,
        "event_conflict",
        "The interaction ID is already recorded with different metadata.",
    )
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    Ui,
    Chat,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AdoptionEvent {
    pub interaction_id: Uuid,
    pub session_id: Uuid,
    pub occurred_at: DateTime<FixedOffset>,
    pub template_id: TemplateId,
    pub source: Source,
    pub action_kinds: Vec<ActionKind>,
    #[serde(
        default,
        deserialize_with = "optional_boolean",
        skip_serializing_if = "Option::is_none"
    )]
    pub from_suggestion: Option<bool>,
}

impl AdoptionEvent {
    pub fn validate(&self) -> Result<(), ApiError> {
        let kinds: HashSet<_> = self.action_kinds.iter().collect();
        if !(1..=6).contains(&kinds.len()) || kinds.len() != self.action_kinds.len() {
            return Err(ApiError::invalid(
                "Provide one to six distinct dashboard action kinds.",
            ));
        }
        if self.source == Source::Ui && self.from_suggestion.is_some() {
            return Err(ApiError::invalid(
                "Suggestion attribution only applies to chat interactions.",
            ));
        }
        if self.occurred_at.offset().local_minus_utc() != 0 {
            return Err(ApiError::invalid("Provide the occurrence time in UTC."));
        }
        Ok(())
    }
}

fn optional_boolean<'de, D>(deserializer: D) -> Result<Option<bool>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    bool::deserialize(deserializer).map(Some)
}
