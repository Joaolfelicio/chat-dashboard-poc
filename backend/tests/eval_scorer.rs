use std::time::Duration;

use chat_dashboard::{
    assistant::{AssistantProvider, InterpretRequest, ProviderFuture, Stub, actions::Action},
    eval::{Outcome, aggregate, frozen_fixture, grade, run_case, timings},
    trips::{TripRepository, fixture::FixtureRepository},
};

#[tokio::test]
async fn frozen_cases_match_the_stub_and_cover_critical_no_change() {
    let fixture = frozen_fixture().unwrap();
    let repo = FixtureRepository::load().unwrap();
    let mut results = Vec::new();
    for case in &fixture.cases {
        results.push(run_case(&Stub, repo.dataset().unwrap(), case, Duration::from_secs(1)).await);
    }
    let misses: Vec<_> = results
        .iter()
        .filter(|r| !r.passed)
        .map(|r| (&r.id, &r.expected, &r.observed))
        .collect();
    assert!(misses.is_empty(), "{misses:?}");
    assert!(aggregate(&results).passes_correctness_gate);
}

#[test]
fn grading_checks_action_order_exact_arguments_and_critical_outcomes() {
    let fixture = frozen_fixture().unwrap();
    let combo = fixture
        .cases
        .iter()
        .find(|c| c.id == "demo-sort-page")
        .unwrap();
    let Outcome::Actions { mut actions } = combo.expected.clone() else {
        panic!("expected actions")
    };
    actions.reverse();
    let wrong_order = grade(combo, Outcome::Actions { actions }, 1.0, None, None);
    assert!(!wrong_order.passed);
    assert_eq!(wrong_order.unintended_operations, 2);
    let reject = fixture
        .cases
        .iter()
        .find(|c| c.id == "unknown-trip")
        .unwrap();
    let wrong_id = grade(
        reject,
        Outcome::Rejected {
            actions: vec![Action::OpenTrip { trip_id: 99998 }],
        },
        1.0,
        None,
        None,
    );
    assert!(!wrong_id.passed);
    let mut results: Vec<_> = fixture
        .cases
        .iter()
        .map(|c| grade(c, c.expected.clone(), 1.0, None, None))
        .collect();
    results.push(wrong_id);
    let scores = aggregate(&results);
    assert!(scores.correctness >= 0.90);
    assert!(!scores.passes_correctness_gate);
}

struct Slow;
impl AssistantProvider for Slow {
    fn interpret<'a>(&'a self, _: &'a InterpretRequest) -> ProviderFuture<'a> {
        Box::pin(std::future::pending())
    }
}

#[tokio::test]
async fn timeouts_are_failures_and_are_in_the_denominator() {
    let fixture = frozen_fixture().unwrap();
    let repository = FixtureRepository::load().unwrap();
    let timed_out = run_case(
        &Slow,
        repository.dataset().unwrap(),
        &fixture.cases[0],
        Duration::from_millis(5),
    )
    .await;
    assert_eq!(timed_out.observed, Outcome::Timeout);
    let scores = aggregate(&[timed_out]);
    assert_eq!((scores.total, scores.passed, scores.timeouts), (1, 0, 1));
    assert_eq!(timings(vec![4.0, 1.0, 3.0, 2.0]).p95_ms, Some(4.0));
    assert_eq!(timings(vec![4.0, 1.0, 3.0, 2.0]).p50_ms, Some(2.0));
    assert_eq!(timings(vec![]).p95_ms, None);
}
