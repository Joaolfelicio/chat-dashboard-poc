use crate::{
    domain::DashboardQuery,
    trips::{TripRepository, fixture::FixtureRepository},
};
use serde_json::json;

use super::query::run;

#[test]
fn combined_filters_and_sort_ties_apply_before_paging() {
    let fixture = FixtureRepository::load().unwrap();
    let filters = json!({
        "dateFrom":"2026-06-01","dateTo":"2026-06-30","station":"downtown",
        "dayType":"weekend","bikeType":"e-bike","minDurationMinutes":20,"text":" E-BIKE "
    });
    let mut rows = Vec::new();
    let mut expected_count = 0;
    for page in 1..=6 {
        let query: DashboardQuery = serde_json::from_value(json!({
            "templateId":"bike-share","filters":filters,"sort":"duration_asc","page":page
        }))
        .unwrap();
        let result = match run(fixture.dataset().unwrap(), query) {
            Ok(result) => result,
            Err(_) if page > 1 => break,
            Err(error) => panic!("unexpected query error: {error:?}"),
        };
        expected_count = result.metrics.matching_trips;
        assert_eq!(
            result.charts.weekly.iter().map(|b| b.count).sum::<usize>(),
            expected_count
        );
        assert_eq!(result.metrics.weekend_share, Some(1.0));
        rows.extend(result.table.rows);
    }
    assert_eq!(rows.len(), expected_count);
    assert!(rows.len() > 8);
    assert!(rows.windows(2).all(|pair| {
        (pair[0].duration_minutes, pair[0].id) < (pair[1].duration_minutes, pair[1].id)
    }));
}
