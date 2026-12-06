use std::{collections::HashSet, time::Duration};

use chat_dashboard::{
    assistant::{
        AssistantProvider, AssistantSource, InterpretRequest, ProviderFuture, ProviderOutput, Stub,
        actions::{Action, Interpretation},
    },
    eval::{
        Outcome, aggregate, decision_fresh_fixture, decision_holdout_fixture, frozen_fixture,
        grade, run_case, timings,
    },
    trips::fixture::FixtureRepository,
};

#[tokio::test]
async fn decision_holdout_has_fresh_prompts_and_forwards_their_chat_history() {
    let baseline = frozen_fixture().unwrap();
    let baseline_prompts: HashSet<_> = baseline.cases.iter().map(|case| &case.prompt).collect();
    let holdout = decision_holdout_fixture().unwrap();
    assert_ne!(baseline.version, holdout.version);
    assert!(
        holdout
            .cases
            .iter()
            .all(|case| !baseline_prompts.contains(&case.prompt))
    );
    let follow_up = holdout
        .cases
        .iter()
        .find(|case| case.id == "context-same-next")
        .unwrap();
    let earlier_prompts: HashSet<_> = baseline_prompts
        .into_iter()
        .chain(holdout.cases.iter().map(|case| &case.prompt))
        .collect();
    assert!(
        decision_fresh_fixture()
            .unwrap()
            .cases
            .iter()
            .all(|case| !earlier_prompts.contains(&case.prompt))
    );
    let repository = FixtureRepository::load().unwrap();

    struct CheckHistory;
    impl AssistantProvider for CheckHistory {
        fn interpret<'a>(&'a self, input: &'a InterpretRequest) -> ProviderFuture<'a> {
            Box::pin(async move {
                assert_eq!(input.recent_messages.len(), 2);
                assert_eq!(input.recent_messages[0].text, "Only Market rides.");
                assert_eq!(input.dashboard.as_ref().unwrap().query.page, 2);
                Ok(ProviderOutput {
                    source: AssistantSource::RustParser,
                    interpretation: Interpretation::Actions {
                        actions: vec![Action::SetPage { page: 3 }],
                    },
                    usage: None,
                })
            })
        }
    }

    let outcome = run_case(
        &CheckHistory,
        repository.dataset().unwrap(),
        follow_up,
        Duration::from_secs(1),
    )
    .await;
    assert!(outcome.passed);
}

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
