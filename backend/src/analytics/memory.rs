use std::{
    collections::{HashMap, hash_map::Entry},
    sync::Mutex,
};

use axum::http::StatusCode;
use uuid::Uuid;

use super::{
    AdoptionEvent,
    report::{AdoptionReport, ReportWindow, summarize},
};
use crate::error::ApiError;

#[derive(Default)]
pub struct MemoryAdoption {
    events: Mutex<HashMap<Uuid, AdoptionEvent>>,
}

impl MemoryAdoption {
    pub fn record(&self, event: AdoptionEvent) -> Result<(), ApiError> {
        event.validate()?;
        let mut events = self.events.lock().map_err(|_| ApiError::unavailable())?;
        match events.entry(event.interaction_id) {
            Entry::Vacant(slot) => {
                slot.insert(event);
            }
            Entry::Occupied(slot) if slot.get() == &event => {}
            Entry::Occupied(_) => {
                return Err(ApiError::new(
                    StatusCode::CONFLICT,
                    "event_conflict",
                    "The interaction ID is already recorded with different metadata.",
                ));
            }
        }
        Ok(())
    }

    pub fn report(&self, window: ReportWindow) -> Result<AdoptionReport, ApiError> {
        let events = self.events.lock().map_err(|_| ApiError::unavailable())?;
        Ok(summarize(
            events.values().filter(|event| window.contains(event)),
        ))
    }
}
