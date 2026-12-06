use serde::{Deserialize, Serialize};

use crate::{
    domain::{DashboardQuery, FilterPatch, Sort, StationFilter, StationId, TrendMode},
    error::ApiError,
};

use super::read_only::ReadRequest;

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionKind {
    SetFilters,
    ClearFilters,
    SetSort,
    SetPage,
    SetTrendMode,
    OpenTrip,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TripSelection {
    Unique,
    Longest,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TripLookup {
    pub selection: TripSelection,
    pub station: Option<StationFilter>,
    pub destination_station: Option<StationId>,
    pub duration_minutes: Option<u32>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    SetFilters {
        patch: FilterPatch,
    },
    ClearFilters,
    SetSort {
        sort: Sort,
    },
    SetPage {
        page: usize,
    },
    SetTrendMode {
        mode: TrendMode,
    },
    LookupTrip {
        lookup: TripLookup,
    },
    ReadDashboard {
        request: ReadRequest,
    },
    OpenTrip {
        #[serde(rename = "tripId")]
        trip_id: u32,
    },
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "outcome", rename_all = "snake_case", deny_unknown_fields)]
pub enum Interpretation {
    Actions {
        actions: Vec<Action>,
    },
    Answer {
        message: String,
        #[serde(
            rename = "rankedTripIds",
            default,
            skip_serializing_if = "Vec::is_empty"
        )]
        ranked_trip_ids: Vec<u32>,
    },
    Clarify {
        message: String,
    },
    Unsupported {
        message: String,
    },
}

pub fn apply_to_query(query: &mut DashboardQuery, action: &Action) -> Result<(), ApiError> {
    match action {
        Action::SetFilters { patch } => {
            query.filters = patch.apply(&query.filters);
            query.page = 1;
            query.normalize()?;
        }
        Action::ClearFilters => {
            query.filters = Default::default();
            query.page = 1;
        }
        Action::SetSort { sort } => {
            query.sort = *sort;
            query.page = 1;
        }
        Action::SetPage { page } => {
            query.page = *page;
            query.normalize()?;
        }
        Action::OpenTrip { trip_id: 0 } => {
            return Err(ApiError::invalid("Trip ID must be positive."));
        }
        Action::LookupTrip { lookup }
            if lookup.selection == TripSelection::Unique
                && lookup.station.is_none()
                && lookup.destination_station.is_none()
                && lookup.duration_minutes.is_none() =>
        {
            return Err(ApiError::invalid(
                "Provide a station or duration to find a trip.",
            ));
        }
        Action::ReadDashboard { request } => {
            request.filters(&query.filters)?;
        }
        Action::SetTrendMode { .. } | Action::OpenTrip { .. } | Action::LookupTrip { .. } => {}
    }
    Ok(())
}

pub fn validate(
    interpretation: &Interpretation,
    query: Option<&DashboardQuery>,
) -> Result<(), ApiError> {
    if let Interpretation::Actions { actions } = interpretation {
        let mut tentative = query
            .cloned()
            .ok_or_else(|| ApiError::invalid("Attach a dashboard first."))?;
        if !(1..=6).contains(&actions.len()) {
            return Err(ApiError::invalid(
                "Send between one and six dashboard changes at a time.",
            ));
        }
        if actions.len() != 1
            && actions
                .iter()
                .any(|action| matches!(action, Action::ReadDashboard { .. }))
        {
            return Err(ApiError::invalid(
                "Send a dashboard question separately from dashboard changes.",
            ));
        }
        for action in actions {
            apply_to_query(&mut tentative, action)?;
        }
    }
    Ok(())
}
