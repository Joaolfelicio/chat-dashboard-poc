use crate::{
    assistant::{
        actions::Interpretation,
        read_only::{ReadOperation, ReadRequest, describe_scope, station_label},
    },
    domain::{DashboardQuery, DayType, Sort},
    error::ApiError,
    trips::TripRepository,
};

pub(super) async fn answer(
    trips: &dyn TripRepository,
    mut query: DashboardQuery,
    request: &ReadRequest,
) -> Result<Interpretation, ApiError> {
    let filters = request.filters(&query.filters)?;
    if request.replaces_view_filter(&query.filters, &filters) {
        return Ok(Interpretation::Clarify {
            message: "The requested criteria conflict with this view. Should I use the current filters or look outside this view?".into(),
        });
    }
    let current = filters == query.filters && !request.all_trips;
    query.filters = filters;
    query.page = 1;
    query.sort = Sort::Fixture;

    let mut ranked_trip_ids = Vec::new();
    let (scope, result) = match request.operation {
        ReadOperation::Count => {
            let scope = describe_scope(&query.filters, current);
            let count = trips.dashboard(query).await?.metrics.matching_trips;
            (
                scope,
                format!(
                    "{} {} matched.",
                    count,
                    if count == 1 { "trip" } else { "trips" }
                ),
            )
        }
        ReadOperation::Longest { limit } => {
            let scope = describe_scope(&query.filters, current);
            query.sort = Sort::DurationDesc;
            let snapshot = trips.dashboard(query).await?;
            let mut rows = Vec::new();
            for (index, trip) in snapshot.table.rows.iter().take(limit).enumerate() {
                ranked_trip_ids.push(trip.id);
                rows.push(format!(
                    "{}. Trip #{} · {} min · {} → {}",
                    index + 1,
                    trip.id,
                    trip.duration_minutes,
                    trip.origin_station,
                    trip.destination_station,
                ));
            }
            let result = if rows.is_empty() {
                "No trips matched.".to_owned()
            } else {
                format!("Longest by duration\n{}", rows.join("\n"))
            };
            (scope, result)
        }
        ReadOperation::CompareDayTypes => {
            let changed = query.filters.day_type.take().is_some()
                | query.filters.day_of_week.take().is_some();
            let scope = describe_scope(&query.filters, current && !changed);
            let mut weekday = query.clone();
            weekday.filters.day_type = Some(DayType::Weekday);
            query.filters.day_type = Some(DayType::Weekend);
            let (weekday, weekend) =
                tokio::try_join!(trips.dashboard(weekday), trips.dashboard(query))?;
            (
                scope,
                compare(
                    "Weekdays",
                    weekday.metrics.matching_trips,
                    "Weekends",
                    weekend.metrics.matching_trips,
                ),
            )
        }
        ReadOperation::CompareDepartures { first, second } => {
            let changed = query.filters.station.take().is_some();
            let scope = describe_scope(&query.filters, current && !changed);
            let mut first_query = query.clone();
            first_query.filters.station = Some(first);
            query.filters.station = Some(second);
            let (left, right) =
                tokio::try_join!(trips.dashboard(first_query), trips.dashboard(query))?;
            (
                scope,
                compare(
                    station_label(first),
                    left.metrics.matching_trips,
                    station_label(second),
                    right.metrics.matching_trips,
                ),
            )
        }
    };
    Ok(Interpretation::Answer {
        message: format!("{scope}.\n{result}"),
        ranked_trip_ids,
    })
}

fn compare(left: &str, first: usize, right: &str, second: usize) -> String {
    let difference = first.abs_diff(second);
    let winner = match first.cmp(&second) {
        std::cmp::Ordering::Greater => left,
        std::cmp::Ordering::Less => right,
        std::cmp::Ordering::Equal => {
            return format!("{left} and {right} tied at {first} trips each.");
        }
    };
    format!("{left} had {first} trips. {right} had {second} trips. {winner} had {difference} more.")
}
