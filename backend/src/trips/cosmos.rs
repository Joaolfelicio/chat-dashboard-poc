use chrono::{Datelike, NaiveDate};
use serde_json::{Value, json};

use super::{DATASET_ID, Dataset, TripRepository, fixture::FixtureRepository};
use crate::{
    cosmos::{CosmosClient, SqlQuery},
    dashboard::query::{PAGE_SIZE, date_bounds, page_offset, render, render_rows, trip_detail},
    domain::{DashboardQuery, DashboardResult, DayType, Sort, Station, Trip, TripDetail, TripRow},
    error::ApiError,
    storage::RepositoryFuture,
};

const CONTAINER: &str = "trips";

pub struct CosmosTrips {
    client: CosmosClient,
    database: String,
    stations: Vec<Station>,
    bounds: (NaiveDate, NaiveDate),
    trip_count: usize,
}

impl CosmosTrips {
    pub fn new(client: CosmosClient, database: String) -> Result<Self, ApiError> {
        // The immutable fixture version also defines the station catalog and chart domain.
        // Only this metadata is retained here. Dashboard rows and details come from Cosmos.
        let fixture = FixtureRepository::load().map_err(|_| ApiError::unavailable())?;
        let dataset = fixture.dataset()?;
        Ok(Self {
            client,
            database,
            stations: dataset.stations.clone(),
            bounds: date_bounds(&dataset.trips)?,
            trip_count: dataset.trips.len(),
        })
    }

    fn matching_with_origins<'a>(
        &'a self,
        trips: &'a [Trip],
    ) -> Result<Vec<(&'a Trip, &'a Station)>, ApiError> {
        trips
            .iter()
            .map(|trip| {
                let origin = self
                    .stations
                    .iter()
                    .find(|station| station.id == trip.origin_station_id)
                    .ok_or_else(ApiError::unavailable)?;
                Ok((trip, origin))
            })
            .collect()
    }

    async fn read_trip(&self, id: u32) -> Result<Option<Trip>, ApiError> {
        let document_id = id.to_string();
        let Some(mut record) = self
            .client
            .read::<Value>(&self.database, CONTAINER, DATASET_ID, &document_id)
            .await?
        else {
            return Ok(None);
        };
        if record["id"].as_str() != Some(document_id.as_str())
            || record["tripId"] != id
            || record["datasetId"] != DATASET_ID
        {
            return Err(ApiError::unavailable());
        }
        let fields = record.as_object_mut().ok_or_else(ApiError::unavailable)?;
        fields.retain(|name, _| {
            matches!(
                name.as_str(),
                "serviceDate"
                    | "originStationId"
                    | "destinationStationId"
                    | "bikeType"
                    | "departureTime"
                    | "arrivalTime"
                    | "durationMinutes"
                    | "distanceKm"
            )
        });
        fields.insert("id".into(), json!(id));
        serde_json::from_value(record)
            .map(Some)
            .map_err(|_| ApiError::unavailable())
    }
}

/// Canonical Cosmos document for the immutable fixture. The deployment seeder
/// uses this shape, including the indexed fields used for server-side filtering.
pub fn hosted_trip_document(dataset: &Dataset, trip: &Trip) -> Result<Value, ApiError> {
    let origin = dataset
        .station(trip.origin_station_id)
        .ok_or_else(ApiError::unavailable)?;
    let destination = dataset
        .station(trip.destination_station_id)
        .ok_or_else(ApiError::unavailable)?;
    Ok(json!({
        "datasetId": DATASET_ID,
        "id": trip.id.to_string(),
        "tripId": trip.id,
        "serviceDate": trip.service_date,
        "originStationId": trip.origin_station_id,
        "destinationStationId": trip.destination_station_id,
        "bikeType": trip.bike_type,
        "departureTime": trip.departure_time,
        "arrivalTime": trip.arrival_time,
        "durationMinutes": trip.duration_minutes,
        "distanceKm": trip.distance_km,
        "originStationName": origin.name,
        "destinationStationName": destination.name,
        "originDowntown": origin.downtown,
        "dayType": DayType::for_weekday(trip.service_date.weekday()),
        "searchLabels": [origin.name.to_lowercase(), trip.bike_type.label().to_lowercase(), trip.id.to_string()],
    }))
}

fn select(query: &DashboardQuery, (first, last): (NaiveDate, NaiveDate)) -> SqlQuery {
    let filters = &query.filters;
    let mut sql = SqlQuery::new(concat!(
        r#"SELECT VALUE {"id":c.tripId,"serviceDate":c.serviceDate,"originStationId":c.originStationId,"#,
        r#""destinationStationId":c.destinationStationId,"bikeType":c.bikeType,"departureTime":c.departureTime,"#,
        r#""arrivalTime":c.arrivalTime,"durationMinutes":c.durationMinutes,"distanceKm":c.distanceKm} "#,
        "FROM c WHERE c.datasetId = @dataset"
    )).bind("@dataset", DATASET_ID);
    if let Some(date) = filters.date_from {
        sql.filter("c.serviceDate >= @from", "@from", date);
    }
    if let Some(date) = filters.date_to {
        sql.filter("c.serviceDate <= @to", "@to", date);
    }
    if let Some(station) = filters.station {
        if let Some(id) = station.station_id() {
            sql.filter("c.originStationId = @origin", "@origin", id);
        } else {
            sql.suffix(" AND c.originDowntown = true");
        }
    }
    if let Some(station) = filters.destination_station {
        sql.filter(
            "c.destinationStationId = @destination",
            "@destination",
            station,
        );
    }
    if let Some(day) = filters.day_type {
        sql.filter("c.dayType = @day", "@day", day);
    }
    if let Some(day) = filters.day_of_week {
        // Use the stored service dates so existing immutable documents need no migration.
        let dates: Vec<_> = first
            .iter_days()
            .take_while(|date| *date <= last)
            .filter(|date| day.matches(date.weekday()))
            .collect();
        sql.filter(
            "ARRAY_CONTAINS(@serviceDays, c.serviceDate)",
            "@serviceDays",
            dates,
        );
    }
    if let Some(bike) = filters.bike_type {
        sql.filter("c.bikeType = @bike", "@bike", bike);
    }
    if let Some(minutes) = filters.min_duration_minutes {
        sql.filter("c.durationMinutes >= @minimum", "@minimum", minutes);
    }
    let text = filters.search_term();
    if !text.is_empty() {
        sql.filter(
            "EXISTS(SELECT VALUE label FROM label IN c.searchLabels WHERE CONTAINS(label, @text))",
            "@text",
            text,
        );
    }
    sql.suffix(match query.sort {
        Sort::Fixture => " ORDER BY c.tripId ASC",
        Sort::DurationAsc => " ORDER BY c.durationMinutes ASC, c.tripId ASC",
        Sort::DurationDesc => " ORDER BY c.durationMinutes DESC, c.tripId ASC",
    });
    sql
}

impl TripRepository for CosmosTrips {
    fn dashboard(&self, mut query: DashboardQuery) -> RepositoryFuture<'_, DashboardResult> {
        Box::pin(async move {
            query.normalize()?;
            let trips = self
                .client
                .query::<Trip>(
                    &self.database,
                    CONTAINER,
                    DATASET_ID,
                    &select(&query, self.bounds),
                )
                .await?;
            let matching = self.matching_with_origins(&trips)?;
            render(&self.stations, self.bounds, &matching, query)
        })
    }

    fn table_rows(&self, mut query: DashboardQuery) -> RepositoryFuture<'_, Vec<TripRow>> {
        Box::pin(async move {
            query.normalize()?;
            let offset = page_offset(query.page)?;
            if offset >= self.trip_count {
                return Err(ApiError::invalid(
                    "That page is outside the current results.",
                ));
            }
            let mut sql = select(&query, self.bounds);
            sql.suffix(" OFFSET @offset LIMIT @limit");
            let sql = sql.bind("@offset", offset).bind("@limit", PAGE_SIZE);
            let trips = self
                .client
                .query::<Trip>(&self.database, CONTAINER, DATASET_ID, &sql)
                .await?;
            if trips.len() > PAGE_SIZE {
                return Err(ApiError::unavailable());
            }
            let matching = self.matching_with_origins(&trips)?;
            render_rows(&self.stations, matching.into_iter(), query.page)
        })
    }

    fn trip(&self, id: u32) -> RepositoryFuture<'_, TripDetail> {
        Box::pin(async move {
            let trip = self
                .read_trip(id)
                .await?
                .ok_or_else(ApiError::trip_not_found)?;
            trip_detail(&trip, &self.stations)
        })
    }

    fn ready(&self) -> RepositoryFuture<'_, ()> {
        Box::pin(async {
            self.read_trip(1)
                .await?
                .map(|_| ())
                .ok_or_else(ApiError::unavailable)
        })
    }
}
