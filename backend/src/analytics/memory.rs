use std::{
    collections::{HashMap, hash_map::Entry},
    sync::Mutex,
};

use uuid::Uuid;

use super::{
    AdoptionEvent, AdoptionRepository, event_conflict,
    report::{AdoptionReport, ReportWindow, summarize},
};
use crate::{error::ApiError, storage::RepositoryFuture};

#[derive(Default)]
pub struct MemoryAdoption {
    events: Mutex<HashMap<Uuid, AdoptionEvent>>,
}

impl MemoryAdoption {
    fn record_event(&self, event: AdoptionEvent) -> Result<(), ApiError> {
        event.validate()?;
        let mut events = self.events.lock().map_err(|_| ApiError::unavailable())?;
        match events.entry(event.interaction_id) {
            Entry::Vacant(slot) => {
                slot.insert(event);
            }
            Entry::Occupied(slot) if slot.get() == &event => {}
            Entry::Occupied(_) => return Err(event_conflict()),
        }
        Ok(())
    }

    fn summarize_window(&self, window: ReportWindow) -> Result<AdoptionReport, ApiError> {
        let events = self.events.lock().map_err(|_| ApiError::unavailable())?;
        Ok(summarize(
            events.values().filter(|event| window.contains(event)),
        ))
    }
}

impl AdoptionRepository for MemoryAdoption {
    fn record(&self, event: AdoptionEvent) -> RepositoryFuture<'_, ()> {
        Box::pin(async move { self.record_event(event) })
    }

    fn report(&self, window: ReportWindow) -> RepositoryFuture<'_, AdoptionReport> {
        Box::pin(async move { self.summarize_window(window) })
    }
}
