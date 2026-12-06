use std::time::Instant;

use axum::{
    Json,
    extract::{Request, State},
    http::HeaderValue,
};

use crate::{
    assistant::{
        self, AssistantSource,
        actions::{Action, Interpretation, apply_to_query},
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
        resolve_ranked_trip(state.trips.as_ref(), query, result.interpretation).await?;
    Ok((
        [
            ("server-timing", timing),
            ("assistant-source", HeaderValue::from_static(source)),
        ],
        Json(interpretation),
    ))
}

async fn resolve_ranked_trip(
    trips: &dyn TripRepository,
    query: Option<DashboardQuery>,
    interpretation: Interpretation,
) -> Result<Interpretation, ApiError> {
    let Interpretation::Actions { mut actions } = interpretation else {
        return Ok(interpretation);
    };
    if !actions.contains(&Action::OpenLongestTrip) {
        return Ok(Interpretation::Actions { actions });
    }
    let mut query = query.ok_or_else(|| ApiError::invalid("Attach a dashboard first."))?;
    for action in &mut actions {
        if *action != Action::OpenLongestTrip {
            apply_to_query(&mut query, action)?;
            continue;
        }
        let ranked = trips
            .dashboard(DashboardQuery {
                sort: Sort::DurationDesc,
                page: 1,
                ..query.clone()
            })
            .await?;
        let Some(trip) = ranked.table.rows.first() else {
            return Ok(Interpretation::Clarify {
                message: "No trips match these filters. Try changing a filter before opening the longest trip.".into(),
            });
        };
        *action = Action::OpenTrip { trip_id: trip.id };
    }
    Ok(Interpretation::Actions { actions })
}
