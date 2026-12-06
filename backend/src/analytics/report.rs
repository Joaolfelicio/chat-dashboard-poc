use std::collections::{BTreeMap, HashSet};

use chrono::{DateTime, FixedOffset};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{AdoptionEvent, Source};
use crate::{assistant::actions::ActionKind, error::ApiError};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReportWindow {
    pub(super) from: Option<DateTime<FixedOffset>>,
    pub(super) to: Option<DateTime<FixedOffset>>,
    pub(super) session_id: Option<Uuid>,
}

impl ReportWindow {
    pub fn between(
        from: DateTime<FixedOffset>,
        to: DateTime<FixedOffset>,
    ) -> Result<Self, ApiError> {
        let window = Self {
            from: Some(from),
            to: Some(to),
            session_id: None,
        };
        window.validate()?;
        Ok(window)
    }

    pub fn validate(&self) -> Result<(), ApiError> {
        if matches!((self.from, self.to), (Some(from), Some(to)) if from > to) {
            return Err(ApiError::invalid(
                "The report start must be on or before the end.",
            ));
        }
        Ok(())
    }

    pub fn contains(&self, event: &AdoptionEvent) -> bool {
        self.from.is_none_or(|time| event.occurred_at >= time)
            && self.to.is_none_or(|time| event.occurred_at < time)
            && self
                .session_id
                .is_none_or(|session| event.session_id == session)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdoptionReport {
    pub total_interactions: usize,
    pub by_source: BTreeMap<Source, usize>,
    pub by_source_and_action: BTreeMap<Source, BTreeMap<ActionKind, usize>>,
    pub active_sessions: usize,
    pub chat_sessions: usize,
    pub chat_interaction_share: Option<f64>,
    pub chat_session_share: Option<f64>,
    pub chat_from_suggestion: usize,
}

pub fn summarize<'a>(events: impl Iterator<Item = &'a AdoptionEvent>) -> AdoptionReport {
    let mut by_source = BTreeMap::from([(Source::Ui, 0), (Source::Chat, 0)]);
    let mut by_source_and_action: BTreeMap<_, BTreeMap<_, usize>> = BTreeMap::from([
        (Source::Ui, BTreeMap::new()),
        (Source::Chat, BTreeMap::new()),
    ]);
    let mut sessions = HashSet::new();
    let mut chat_sessions = HashSet::new();
    let mut chat_from_suggestion = 0;
    for event in events {
        *by_source.entry(event.source).or_default() += 1;
        let source_actions = by_source_and_action.entry(event.source).or_default();
        for kind in &event.action_kinds {
            *source_actions.entry(*kind).or_default() += 1;
        }
        sessions.insert(event.session_id);
        if event.source == Source::Chat {
            chat_sessions.insert(event.session_id);
            chat_from_suggestion += usize::from(event.from_suggestion == Some(true));
        }
    }
    let total_interactions = by_source.values().sum();
    let rate = |numerator: usize, denominator: usize| {
        (denominator > 0).then(|| numerator as f64 / denominator as f64)
    };
    AdoptionReport {
        chat_interaction_share: rate(by_source[&Source::Chat], total_interactions),
        chat_session_share: rate(chat_sessions.len(), sessions.len()),
        active_sessions: sessions.len(),
        chat_sessions: chat_sessions.len(),
        total_interactions,
        by_source,
        by_source_and_action,
        chat_from_suggestion,
    }
}
