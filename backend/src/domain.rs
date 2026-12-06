use chrono::{DateTime, FixedOffset, NaiveDate, Weekday};
use serde::{Deserialize, Serialize};

use crate::error::ApiError;

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum StationId {
    Central,
    Market,
    Union,
    Riverside,
    WestPark,
    Lakeside,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum StationFilter {
    Downtown,
    Central,
    Market,
    Union,
    Riverside,
    WestPark,
    Lakeside,
}

impl StationFilter {
    pub fn matches(self, station: &Station) -> bool {
        self.station_id()
            .map_or(station.downtown, |id| station.id == id)
    }

    pub fn station_id(self) -> Option<StationId> {
        match self {
            Self::Downtown => None,
            Self::Central => Some(StationId::Central),
            Self::Market => Some(StationId::Market),
            Self::Union => Some(StationId::Union),
            Self::Riverside => Some(StationId::Riverside),
            Self::WestPark => Some(StationId::WestPark),
            Self::Lakeside => Some(StationId::Lakeside),
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum BikeType {
    Classic,
    EBike,
}

impl BikeType {
    pub fn label(self) -> &'static str {
        match self {
            Self::Classic => "Classic",
            Self::EBike => "E-bike",
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DayType {
    Weekday,
    Weekend,
}

impl DayType {
    pub(crate) fn matches(self, day: Weekday) -> bool {
        self == Self::for_weekday(day)
    }

    pub(crate) fn for_weekday(day: Weekday) -> Self {
        match day {
            Weekday::Sat | Weekday::Sun => Self::Weekend,
            _ => Self::Weekday,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DayOfWeek {
    Monday,
    Tuesday,
    Wednesday,
    Thursday,
    Friday,
    Saturday,
    Sunday,
}

impl DayOfWeek {
    pub(crate) const ALL: [Self; 7] = [
        Self::Monday,
        Self::Tuesday,
        Self::Wednesday,
        Self::Thursday,
        Self::Friday,
        Self::Saturday,
        Self::Sunday,
    ];

    pub(crate) fn matches(self, day: Weekday) -> bool {
        Self::ALL[day.num_days_from_monday() as usize] == self
    }

    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Monday => "monday",
            Self::Tuesday => "tuesday",
            Self::Wednesday => "wednesday",
            Self::Thursday => "thursday",
            Self::Friday => "friday",
            Self::Saturday => "saturday",
            Self::Sunday => "sunday",
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Sort {
    Fixture,
    DurationAsc,
    DurationDesc,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub enum TemplateId {
    #[serde(rename = "bike-share")]
    BikeShare,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TrendMode {
    Line,
    Bar,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Station {
    pub id: StationId,
    pub name: String,
    pub downtown: bool,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Trip {
    pub id: u32,
    pub service_date: NaiveDate,
    pub origin_station_id: StationId,
    pub destination_station_id: StationId,
    pub bike_type: BikeType,
    pub departure_time: DateTime<FixedOffset>,
    pub arrival_time: DateTime<FixedOffset>,
    pub duration_minutes: u32,
    pub distance_km: f64,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FilterSet {
    pub date_from: Option<NaiveDate>,
    pub date_to: Option<NaiveDate>,
    pub text: Option<String>,
    pub station: Option<StationFilter>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub destination_station: Option<StationId>,
    pub day_type: Option<DayType>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub day_of_week: Option<DayOfWeek>,
    pub bike_type: Option<BikeType>,
    pub min_duration_minutes: Option<u32>,
}

impl FilterSet {
    pub(crate) fn matches_weekday(&self, day: Weekday) -> bool {
        self.day_type.is_none_or(|kind| kind.matches(day))
            && self
                .day_of_week
                .is_none_or(|selected| selected.matches(day))
    }

    pub(crate) fn search_term(&self) -> String {
        let text = self.text.as_deref().unwrap_or_default().to_lowercase();
        if let Some(id) = text
            .strip_prefix('#')
            .filter(|term| !term.is_empty() && term.bytes().all(|byte| byte.is_ascii_digit()))
        {
            return id.to_owned();
        }
        text
    }

    pub fn normalize(&mut self) -> Result<(), ApiError> {
        self.text = self.text.take().and_then(|value| {
            let trimmed = value.trim();
            (!trimmed.is_empty()).then(|| trimmed.to_owned())
        });
        if self
            .text
            .as_ref()
            .is_some_and(|text| text.chars().count() > 100)
        {
            return Err(ApiError::invalid(
                "Search text must contain at most 100 characters.",
            ));
        }
        if matches!((self.date_from, self.date_to), (Some(from), Some(to)) if from > to) {
            return Err(ApiError::invalid(
                "Start date must be on or before end date.",
            ));
        }
        Ok(())
    }
}

fn present<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FilterPatch {
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub date_from: Option<Option<NaiveDate>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub date_to: Option<Option<NaiveDate>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub text: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub station: Option<Option<StationFilter>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub destination_station: Option<Option<StationId>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub day_type: Option<Option<DayType>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub day_of_week: Option<Option<DayOfWeek>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub bike_type: Option<Option<BikeType>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub min_duration_minutes: Option<Option<u32>>,
}

impl FilterPatch {
    pub fn apply(&self, current: &FilterSet) -> FilterSet {
        FilterSet {
            date_from: self.date_from.unwrap_or(current.date_from),
            date_to: self.date_to.unwrap_or(current.date_to),
            text: self.text.clone().unwrap_or_else(|| current.text.clone()),
            station: self.station.unwrap_or(current.station),
            destination_station: self
                .destination_station
                .unwrap_or(current.destination_station),
            day_type: self.day_type.unwrap_or(current.day_type),
            day_of_week: self.day_of_week.unwrap_or(current.day_of_week),
            bike_type: self.bike_type.unwrap_or(current.bike_type),
            min_duration_minutes: self
                .min_duration_minutes
                .unwrap_or(current.min_duration_minutes),
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DashboardQuery {
    pub template_id: TemplateId,
    pub filters: FilterSet,
    pub sort: Sort,
    pub page: usize,
}

impl DashboardQuery {
    pub fn normalize(&mut self) -> Result<(), ApiError> {
        if self.page == 0 {
            return Err(ApiError::invalid("Page must be at least one."));
        }
        self.filters.normalize()
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TripRow {
    pub id: u32,
    pub service_date: NaiveDate,
    pub origin_station: String,
    pub destination_station: String,
    pub bike_type: BikeType,
    pub duration_minutes: u32,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TripDetail {
    pub trip: TripRow,
    pub destination_station: String,
    pub departure_time: DateTime<FixedOffset>,
    pub arrival_time: DateTime<FixedOffset>,
    pub distance_km: f64,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Metrics {
    pub matching_trips: usize,
    pub average_duration_minutes: Option<f64>,
    pub active_stations: usize,
    pub weekend_share: Option<f64>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Bucket {
    pub key: String,
    pub label: String,
    pub count: usize,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Charts {
    pub weekly: Vec<Bucket>,
    pub station: Vec<Bucket>,
    pub day_of_week: Vec<Bucket>,
    pub duration: Vec<Bucket>,
    pub bike_type: Vec<Bucket>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TablePage {
    pub page: usize,
    pub page_size: usize,
    pub page_count: usize,
    pub rows: Vec<TripRow>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct DashboardResult {
    pub metrics: Metrics,
    pub charts: Charts,
    pub table: TablePage,
}
