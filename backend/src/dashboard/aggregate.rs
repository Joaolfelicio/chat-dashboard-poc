use chrono::{Datelike, Days};

use crate::{
    domain::{BikeType, Bucket, Charts, DayType, FilterSet, Metrics, Station, Trip},
    error::ApiError,
    trips::Dataset,
};

use super::query::is_weekend;

fn bucket(key: impl Into<String>, label: impl Into<String>) -> Bucket {
    Bucket {
        key: key.into(),
        label: label.into(),
        count: 0,
    }
}

pub(super) fn aggregate(
    dataset: &Dataset,
    matching: &[(&Trip, &Station)],
    filters: &FilterSet,
) -> Result<(Metrics, Charts), ApiError> {
    let start = dataset
        .trips
        .iter()
        .map(|trip| trip.service_date)
        .min()
        .ok_or_else(ApiError::unavailable)?;
    let end = dataset
        .trips
        .iter()
        .map(|trip| trip.service_date)
        .max()
        .ok_or_else(ApiError::unavailable)?;
    let from = filters.date_from.unwrap_or(start).max(start);
    let to = filters.date_to.unwrap_or(end).min(end);
    let week_number = |date| chrono::NaiveDate::signed_duration_since(date, start).num_days() / 7;
    let mut weekly: Vec<_> = if from <= to {
        (week_number(from)..=week_number(to))
            .map(|index| {
                let week_start = start + Days::new(index as u64 * 7);
                let label = week_start.max(from).format("%b %-d").to_string();
                bucket(week_start.to_string(), label)
            })
            .collect()
    } else {
        Vec::new()
    };
    let mut stations: Vec<_> = dataset
        .stations
        .iter()
        .map(|station| bucket(station.name.to_lowercase().replace(' ', "-"), &station.name))
        .collect();
    let mut day_of_week: Vec<_> = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        .into_iter()
        .map(|day| bucket(day.to_lowercase(), day))
        .collect();
    let mut duration: Vec<_> = [
        ("0-14", "0–14 min"),
        ("15-29", "15–29 min"),
        ("30-44", "30–44 min"),
        ("45+", "45+ min"),
    ]
    .into_iter()
    .map(|(key, label)| bucket(key, label))
    .collect();
    let mut bike_type = vec![bucket("classic", "Classic"), bucket("e-bike", "E-bike")];

    let mut minutes = 0_u64;
    let mut weekends = 0;
    for (trip, station) in matching {
        minutes += u64::from(trip.duration_minutes);
        weekends += usize::from(is_weekend(trip));
        let week_index = usize::try_from(week_number(trip.service_date) - week_number(from))
            .map_err(|_| ApiError::unavailable())?;
        weekly
            .get_mut(week_index)
            .ok_or_else(ApiError::unavailable)?
            .count += 1;
        let station_index = dataset
            .stations
            .iter()
            .position(|item| item.id == station.id)
            .ok_or_else(ApiError::unavailable)?;
        stations[station_index].count += 1;
        day_of_week[trip.service_date.weekday().num_days_from_monday() as usize].count += 1;
        duration[(trip.duration_minutes / 15).min(3) as usize].count += 1;
        bike_type[usize::from(trip.bike_type == BikeType::EBike)].count += 1;
    }

    let count = matching.len();
    let metrics = Metrics {
        matching_trips: count,
        average_duration_minutes: (count > 0).then(|| minutes as f64 / count as f64),
        active_stations: stations.iter().filter(|entry| entry.count > 0).count(),
        weekend_share: (count > 0).then(|| weekends as f64 / count as f64),
    };
    let mut station: Vec<_> = stations
        .into_iter()
        .zip(&dataset.stations)
        .filter(|(_, item)| {
            filters
                .station
                .is_none_or(|selected| selected.matches(item))
        })
        .map(|(bucket, _)| bucket)
        .collect();
    station.sort_by(|first, second| second.count.cmp(&first.count));
    let day_of_week = day_of_week
        .into_iter()
        .enumerate()
        .filter(|(i, _)| {
            filters
                .day_type
                .is_none_or(|day| (*i >= 5) == (day == DayType::Weekend))
        })
        .map(|(_, bucket)| bucket)
        .collect();

    Ok((
        metrics,
        Charts {
            weekly,
            station,
            day_of_week,
            duration,
            bike_type,
        },
    ))
}
