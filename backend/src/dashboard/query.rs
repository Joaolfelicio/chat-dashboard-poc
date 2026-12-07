use chrono::{Datelike, NaiveDate};

use crate::{
    domain::{
        DashboardQuery, DashboardResult, FilterSet, Sort, Station, TablePage, Trip, TripDetail,
        TripRow,
    },
    error::ApiError,
    trips::Dataset,
};

use super::aggregate::aggregate;

pub(crate) const PAGE_SIZE: usize = 8;

fn matches(trip: &Trip, station: &Station, filters: &FilterSet, text: &str) -> bool {
    filters
        .date_from
        .is_none_or(|date| trip.service_date >= date)
        && filters.date_to.is_none_or(|date| trip.service_date <= date)
        && filters
            .station
            .is_none_or(|selected| selected.matches(station))
        && filters
            .destination_station
            .is_none_or(|selected| selected == trip.destination_station_id)
        && filters.matches_weekday(trip.service_date.weekday())
        && filters.bike_type.is_none_or(|bike| bike == trip.bike_type)
        && filters
            .min_duration_minutes
            .is_none_or(|min| trip.duration_minutes >= min)
        && (text.is_empty()
            || station.name.to_lowercase().contains(text)
            || trip.bike_type.label().to_lowercase().contains(text)
            || trip.id.to_string().contains(text))
}

fn trip_row(trip: &Trip, origin: &Station, destination: &Station) -> TripRow {
    TripRow {
        id: trip.id,
        service_date: trip.service_date,
        origin_station: origin.name.clone(),
        destination_station: destination.name.clone(),
        bike_type: trip.bike_type,
        duration_minutes: trip.duration_minutes,
    }
}

pub fn run(dataset: &Dataset, mut query: DashboardQuery) -> Result<DashboardResult, ApiError> {
    query.normalize()?;
    let matching = matching_trips(dataset, &query)?;
    render(
        &dataset.stations,
        date_bounds(&dataset.trips)?,
        &matching,
        query,
    )
}

pub(crate) fn table_rows(
    dataset: &Dataset,
    mut query: DashboardQuery,
) -> Result<Vec<TripRow>, ApiError> {
    query.normalize()?;
    let matching = matching_trips(dataset, &query)?;
    let rows = matching
        .iter()
        .skip(page_offset(query.page)?)
        .take(PAGE_SIZE);
    render_rows(&dataset.stations, rows.copied(), query.page)
}

fn matching_trips<'a>(
    dataset: &'a Dataset,
    query: &DashboardQuery,
) -> Result<Vec<(&'a Trip, &'a Station)>, ApiError> {
    let search = query.filters.search_term();
    let mut matching = Vec::new();
    for trip in &dataset.trips {
        let station = dataset
            .station(trip.origin_station_id)
            .ok_or_else(ApiError::unavailable)?;
        if matches(trip, station, &query.filters, &search) {
            matching.push((trip, station));
        }
    }
    match query.sort {
        Sort::Fixture => {}
        Sort::DurationAsc => {
            matching.sort_unstable_by_key(|(trip, _)| (trip.duration_minutes, trip.id))
        }
        Sort::DurationDesc => matching
            .sort_unstable_by_key(|(trip, _)| (std::cmp::Reverse(trip.duration_minutes), trip.id)),
    }
    Ok(matching)
}

pub(crate) fn date_bounds(trips: &[Trip]) -> Result<(NaiveDate, NaiveDate), ApiError> {
    let mut dates = trips.iter().map(|trip| trip.service_date);
    let first = dates.next().ok_or_else(ApiError::unavailable)?;
    Ok(dates.fold((first, first), |(min, max), date| {
        (min.min(date), max.max(date))
    }))
}

pub(crate) fn trip_detail(trip: &Trip, stations: &[Station]) -> Result<TripDetail, ApiError> {
    let origin = stations
        .iter()
        .find(|station| station.id == trip.origin_station_id)
        .ok_or_else(ApiError::unavailable)?;
    let destination = stations
        .iter()
        .find(|station| station.id == trip.destination_station_id)
        .ok_or_else(ApiError::unavailable)?;
    Ok(TripDetail {
        trip: trip_row(trip, origin, destination),
        destination_station: destination.name.clone(),
        departure_time: trip.departure_time,
        arrival_time: trip.arrival_time,
        distance_km: trip.distance_km,
    })
}

pub(crate) fn render(
    stations: &[Station],
    bounds: (NaiveDate, NaiveDate),
    matching: &[(&Trip, &Station)],
    query: DashboardQuery,
) -> Result<DashboardResult, ApiError> {
    let page_count = matching.len().div_ceil(PAGE_SIZE).max(1);
    if query.page > page_count {
        return Err(outside_page());
    }
    let (metrics, charts) = aggregate(stations, bounds, matching, &query.filters)?;
    let window = matching
        .iter()
        .skip(page_offset(query.page)?)
        .take(PAGE_SIZE);
    let rows = render_rows(stations, window.copied(), query.page)?;
    let table = TablePage {
        page: query.page,
        page_size: PAGE_SIZE,
        page_count,
        rows,
    };
    Ok(DashboardResult {
        metrics,
        charts,
        table,
    })
}

pub(crate) fn page_offset(page: usize) -> Result<usize, ApiError> {
    page.checked_sub(1)
        .and_then(|index| index.checked_mul(PAGE_SIZE))
        .ok_or_else(outside_page)
}

fn outside_page() -> ApiError {
    ApiError::invalid("That page is outside the current results.")
}

pub(crate) fn render_rows<'a>(
    stations: &[Station],
    matching: impl Iterator<Item = (&'a Trip, &'a Station)>,
    page: usize,
) -> Result<Vec<TripRow>, ApiError> {
    let rows: Vec<_> = matching
        .map(|(trip, origin)| {
            let destination = stations
                .iter()
                .find(|station| station.id == trip.destination_station_id)
                .ok_or_else(ApiError::unavailable)?;
            Ok(trip_row(trip, origin, destination))
        })
        .collect::<Result<_, ApiError>>()?;
    if page > 1 && rows.is_empty() {
        return Err(outside_page());
    }
    Ok(rows)
}
