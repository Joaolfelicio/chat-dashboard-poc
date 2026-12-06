use chrono::SecondsFormat;
use serde_json::{Value, json};

use super::{
    AdoptionEvent, AdoptionRepository, event_conflict,
    report::{AdoptionReport, ReportWindow, summarize},
};
use crate::{
    cosmos::{CosmosClient, SqlQuery},
    error::ApiError,
    storage::RepositoryFuture,
};

const CONTAINER: &str = "adoption";

pub struct CosmosAdoption {
    client: CosmosClient,
    database: String,
    pilot_id: String,
}

impl CosmosAdoption {
    pub fn new(client: CosmosClient, database: String, pilot_id: String) -> Self {
        Self {
            client,
            database,
            pilot_id,
        }
    }
}

impl AdoptionRepository for CosmosAdoption {
    fn record(&self, event: AdoptionEvent) -> RepositoryFuture<'_, ()> {
        Box::pin(async move {
            event.validate()?;
            let id = event.interaction_id.to_string();
            let mut document = serde_json::to_value(&event).map_err(|_| ApiError::unavailable())?;
            document["id"] = json!(id);
            document["pilotId"] = json!(self.pilot_id);
            document["occurredAt"] = json!(
                event
                    .occurred_at
                    .to_rfc3339_opts(SecondsFormat::Nanos, true)
            );
            let created = self
                .client
                .create(&self.database, CONTAINER, &self.pilot_id, &document)
                .await?;
            if created {
                return Ok(());
            }

            let existing = self
                .client
                .read::<Value>(&self.database, CONTAINER, &self.pilot_id, &id)
                .await?
                .ok_or_else(ApiError::unavailable)?;
            if existing["id"] != id || existing["pilotId"] != self.pilot_id {
                return Err(ApiError::unavailable());
            }
            let existing = decode_event(existing)?;
            if existing == event {
                Ok(())
            } else {
                Err(event_conflict())
            }
        })
    }

    fn report(&self, window: ReportWindow) -> RepositoryFuture<'_, AdoptionReport> {
        Box::pin(async move {
            let events = self.events(window).await?;
            Ok(summarize(events.iter()))
        })
    }
}

impl CosmosAdoption {
    pub async fn events(&self, window: ReportWindow) -> Result<Vec<AdoptionEvent>, ApiError> {
        window.validate()?;
        let mut sql = SqlQuery::new(concat!(
            "SELECT c.interactionId, c.sessionId, c.occurredAt, c.templateId, ",
            "c.source, c.actionKinds, c.fromSuggestion FROM c WHERE c.pilotId = @pilot"
        ))
        .bind("@pilot", &self.pilot_id);
        if let Some(from) = window.from {
            sql.filter(
                "c.occurredAt >= @from",
                "@from",
                from.to_utc().to_rfc3339_opts(SecondsFormat::Nanos, true),
            );
        }
        if let Some(to) = window.to {
            sql.filter(
                "c.occurredAt < @to",
                "@to",
                to.to_utc().to_rfc3339_opts(SecondsFormat::Nanos, true),
            );
        }
        if let Some(session) = window.session_id {
            sql.filter("c.sessionId = @session", "@session", session);
        }
        self.client
            .query(&self.database, CONTAINER, &self.pilot_id, &sql)
            .await
    }
}

fn decode_event(mut document: Value) -> Result<AdoptionEvent, ApiError> {
    let fields = document.as_object_mut().ok_or_else(ApiError::unavailable)?;
    fields.retain(|key, _| key != "id" && key != "pilotId" && !key.starts_with('_'));
    serde_json::from_value(document).map_err(|_| ApiError::unavailable())
}
