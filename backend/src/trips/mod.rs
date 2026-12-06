pub mod cosmos;
pub mod fixture;

pub const DATASET_ID: &str = "bike-share-v1";

use crate::{
    domain::{DashboardQuery, DashboardResult, Station, StationId, Trip, TripDetail},
    storage::RepositoryFuture,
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
    fn dashboard(&self, query: DashboardQuery) -> RepositoryFuture<'_, DashboardResult>;
    fn trip(&self, id: u32) -> RepositoryFuture<'_, TripDetail>;
    fn ready(&self) -> RepositoryFuture<'_, ()>;
}
