use std::time::Instant;

use axum::{
    Json,
    extract::{Request, State},
    http::HeaderValue,
};

use crate::{
    assistant::{
        self, AssistantSource,
        actions::{Action, Interpretation, TripSelection, apply_to_query},
    },
    domain::{DashboardQuery, Sort},
    error::{ApiError, json_body},
    router::AppState,
    trips::TripRepository,
};

pub async fn interpret(
    State(state): State<AppState>,
    request: Request,
) -> Result<([(&'static str, HeaderValue); 2], Json<Interpretation>), ApiError> {
    let input: assistant::InterpretRequest = json_body(request).await?;
    let query = input.dashboard.as_ref().map(|view| view.query.clone());
    let start = Instant::now();
    let result = assistant::interpret(state.assistant.as_ref(), input).await?;
    let milliseconds = start.elapsed().as_secs_f64() * 1000.0;
    let timing =
        HeaderValue::from_str(&format!("model;dur={milliseconds:.3}")).expect("numeric duration");
    let source = match result.source {
        AssistantSource::RustRule => "rust_rule",
        AssistantSource::RustParser => "rust_parser",
        AssistantSource::Decision => "decision",
        AssistantSource::StructuredModel => "structured_model",
    };
    let interpretation =
        resolve_trip_lookups(state.trips.as_ref(), query, result.interpretation).await?;
    Ok((
        [
            ("server-timing", timing),
            ("assistant-source", HeaderValue::from_static(source)),
        ],
        Json(interpretation),
    ))
}

async fn resolve_trip_lookups(
    trips: &dyn TripRepository,
    query: Option<DashboardQuery>,
    interpretation: Interpretation,
) -> Result<Interpretation, ApiError> {
    let Interpretation::Actions { mut actions } = interpretation else {
        return Ok(interpretation);
    };
    if let [Action::ReadDashboard { request }] = actions.as_slice() {
        let query = query.ok_or_else(|| ApiError::invalid("Attach a dashboard first."))?;
        return super::answer::answer(trips, query, request).await;
    }
    if !actions
        .iter()
        .any(|action| matches!(action, Action::LookupTrip { .. }))
    {
        return Ok(Interpretation::Actions { actions });
    }
    let mut query = query.ok_or_else(|| ApiError::invalid("Attach a dashboard first."))?;
    for action in &mut actions {
        let Action::LookupTrip { lookup } = action else {
            apply_to_query(&mut query, action)?;
            continue;
        };
        let mut lookup_query = query.clone();
        lookup_query.page = 1;
        lookup_query.sort = match (lookup.duration_minutes, lookup.selection) {
            (Some(_), _) => Sort::DurationAsc,
            (None, TripSelection::Longest) => Sort::DurationDesc,
            (None, TripSelection::Unique) => Sort::Fixture,
        };
        let filters = &mut lookup_query.filters;
        filters.station = lookup.station.or(filters.station);
        filters.destination_station = lookup.destination_station.or(filters.destination_station);
        filters.min_duration_minutes = lookup.duration_minutes.or(filters.min_duration_minutes);

        // In duration order, exact matches are at the head of the lower-bounded query.
        let result = trips.dashboard(lookup_query).await?;
        let mut matches = result.table.rows.iter().filter(|trip| {
            lookup
                .duration_minutes
                .is_none_or(|minutes| trip.duration_minutes == minutes)
        });
        let Some(first) = matches.next() else {
            return Ok(Interpretation::Clarify {
                message: "No trips matched that description. Try a different route or duration, or enter a trip number.".into(),
            });
        };
        if let Some(other) = matches.next().filter(|other| {
            lookup.selection == TripSelection::Unique
                || first.duration_minutes == other.duration_minutes
        }) {
            return Ok(Interpretation::Clarify {
                message: format!(
                    "Multiple trips match, including #{} and #{}. Which trip number should I open?",
                    first.id, other.id
                ),
            });
        }
        *action = Action::OpenTrip { trip_id: first.id };
    }
    Ok(Interpretation::Actions { actions })
}
