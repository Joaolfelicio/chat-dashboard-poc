pub mod fixture;

use crate::{
    domain::{Station, StationId, Trip},
    error::ApiError,
};

pub struct Dataset {
    pub stations: Vec<Station>,
    pub trips: Vec<Trip>,
}

impl Dataset {
    pub fn station(&self, id: StationId) -> Option<&Station> {
        self.stations.iter().find(|station| station.id == id)
    }

    pub fn trip(&self, id: u32) -> Option<&Trip> {
        self.trips.iter().find(|trip| trip.id == id)
    }
}

pub trait TripRepository: Send + Sync {
    fn dataset(&self) -> Result<&Dataset, ApiError>;
}
