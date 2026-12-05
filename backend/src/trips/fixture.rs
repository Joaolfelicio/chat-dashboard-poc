use std::collections::HashSet;

use chrono::{NaiveDate, Offset};
use chrono_tz::America::Chicago;
use serde::Deserialize;

use super::{Dataset, TripRepository};
use crate::{
    domain::{Station, Trip},
    error::ApiError,
};

const FIXTURE: &str = include_str!("../../../fixtures/bike-share-v1.json");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Fixture {
    dataset_id: String,
    time_zone: String,
    stations: Vec<Station>,
    trips: Vec<Trip>,
}

pub struct FixtureRepository(Dataset);

impl FixtureRepository {
    pub fn load() -> Result<Self, &'static str> {
        let fixture: Fixture =
            serde_json::from_str(FIXTURE).map_err(|_| "Fixture JSON is invalid")?;
        let from = NaiveDate::from_ymd_opt(2026, 4, 6).expect("valid fixture start");
        let to = NaiveDate::from_ymd_opt(2026, 6, 28).expect("valid fixture end");
        let stations: HashSet<_> = fixture.stations.iter().map(|station| station.id).collect();
        if fixture.dataset_id != "bike-share-v1"
            || fixture.time_zone != "America/Chicago"
            || fixture.trips.len() != 996
            || stations.len() != 6
            || fixture.stations.len() != 6
            || fixture
                .stations
                .iter()
                .any(|station| station.name.trim().is_empty())
        {
            return Err("Fixture manifest does not match bike-share-v1");
        }
        for (index, trip) in fixture.trips.iter().enumerate() {
            let local_departure = trip.departure_time.with_timezone(&Chicago);
            let local_arrival = trip.arrival_time.with_timezone(&Chicago);
            if trip.id as usize != index + 1
                || !(from..=to).contains(&trip.service_date)
                || local_departure.date_naive() != trip.service_date
                || trip.departure_time.offset() != &local_departure.offset().fix()
                || trip.arrival_time.offset() != &local_arrival.offset().fix()
                || !stations.contains(&trip.origin_station_id)
                || !stations.contains(&trip.destination_station_id)
                || trip.duration_minutes == 0
                || (trip.arrival_time - trip.departure_time).num_seconds()
                    != i64::from(trip.duration_minutes) * 60
                || !trip.distance_km.is_finite()
                || trip.distance_km < 0.0
            {
                return Err("A fixture trip failed integrity validation");
            }
        }
        Ok(Self(Dataset {
            stations: fixture.stations,
            trips: fixture.trips,
        }))
    }
}

impl TripRepository for FixtureRepository {
    fn dataset(&self) -> Result<&Dataset, ApiError> {
        Ok(&self.0)
    }
}
