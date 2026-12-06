use serde::{Deserialize, Serialize};

use crate::{
    domain::{DashboardQuery, FilterPatch, Sort, TrendMode},
    error::ApiError,
};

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
    OpenLongestTrip,
    OpenTrip {
        #[serde(rename = "tripId")]
        trip_id: u32,
    },
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "outcome", rename_all = "snake_case", deny_unknown_fields)]
pub enum Interpretation {
    Actions { actions: Vec<Action> },
    Clarify { message: String },
    Unsupported { message: String },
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
        Action::SetTrendMode { .. } | Action::OpenTrip { .. } | Action::OpenLongestTrip => {}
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
        for action in actions {
            apply_to_query(&mut tentative, action)?;
        }
    }
    Ok(())
}
