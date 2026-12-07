use std::{
    collections::HashSet,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};

use crate::{
    assistant::{
        self, AssistantProvider, DashboardContext, InterpretRequest, Message, TokenUsage,
        actions::{Action, Interpretation, apply_to_query},
    },
    dashboard::query,
    trips::Dataset,
};

const CORRECTNESS_MIN: f64 = 0.90;
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(10);
const PRODUCT_REGRESSION_FIXTURE: &str =
    include_str!("../../../fixtures/evals/product-regression-v1.json");
const FILTER_WORDING_FIXTURE: &str = include_str!("../../../fixtures/evals/filter-wording-v1.json");
const FROZEN_FIXTURE: &str = include_str!("../../../fixtures/evals/v0.1.json");
const DECISION_HOLDOUT_FIXTURE: &str =
    include_str!("../../../fixtures/evals/decision-holdout-v1.json");
const DECISION_FRESH_FIXTURE: &str =
    include_str!("../../../fixtures/evals/decision-phrasing-v1.json");
const DECISION_CONTEXT_FIXTURE: &str =
    include_str!("../../../fixtures/evals/decision-context-v1.json");

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Fixture {
    pub version: String,
    pub cases: Vec<EvalCase>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EvalCase {
    pub id: String,
    pub prompt: String,
    #[serde(default)]
    pub recent_messages: Vec<Message>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub dashboard: Option<DashboardContext>,
    pub expected: Outcome,
    pub critical: bool,
}

impl EvalCase {
    fn request(&self) -> InterpretRequest {
        InterpretRequest {
            message: self.prompt.clone(),
            recent_messages: self.recent_messages.clone(),
            dashboard: self.dashboard.clone(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "outcome", rename_all = "snake_case", deny_unknown_fields)]
pub enum Outcome {
    Actions { actions: Vec<Action> },
    Clarify,
    Unsupported,
    Answer,
    Rejected { actions: Vec<Action> },
    Invalid,
    Error,
    Timeout,
}

pub fn product_regression_fixture() -> Result<Fixture, &'static str> {
    parse_fixture(PRODUCT_REGRESSION_FIXTURE)
}

pub fn filter_wording_fixture() -> Result<Fixture, &'static str> {
    parse_inventory(FILTER_WORDING_FIXTURE, 41..=80)
}

pub fn frozen_fixture() -> Result<Fixture, &'static str> {
    parse_fixture(FROZEN_FIXTURE)
}

pub fn decision_holdout_fixture() -> Result<Fixture, &'static str> {
    parse_fixture(DECISION_HOLDOUT_FIXTURE)
}

pub fn decision_fresh_fixture() -> Result<Fixture, &'static str> {
    parse_fixture(DECISION_FRESH_FIXTURE)
}

pub fn decision_context_fixture() -> Result<Fixture, &'static str> {
    parse_fixture(DECISION_CONTEXT_FIXTURE)
}

fn parse_fixture(source: &str) -> Result<Fixture, &'static str> {
    parse_inventory(source, 25..=40)
}

fn parse_inventory(
    source: &str,
    case_count: std::ops::RangeInclusive<usize>,
) -> Result<Fixture, &'static str> {
    let fixture: Fixture =
        serde_json::from_str(source).map_err(|_| "Malformed evaluation fixture")?;
    let unique: HashSet<_> = fixture.cases.iter().map(|case| &case.id).collect();
    if fixture.version.is_empty()
        || !case_count.contains(&fixture.cases.len())
        || unique.len() != fixture.cases.len()
        || !fixture.cases.iter().any(|case| case.critical)
        || fixture.cases.iter().any(|case| {
            case.id.is_empty()
                || case.prompt.trim().is_empty()
                || matches!(
                    case.expected,
                    Outcome::Invalid | Outcome::Error | Outcome::Timeout
                )
        })
    {
        return Err("Invalid evaluation fixture inventory");
    }
    Ok(fixture)
}

pub fn observe(
    dataset: &Dataset,
    dashboard: Option<&DashboardContext>,
    result: Interpretation,
) -> Outcome {
    let actions = match result {
        Interpretation::Clarify { .. } => return Outcome::Clarify,
        Interpretation::Unsupported { .. } => return Outcome::Unsupported,
        Interpretation::Answer { .. } => return Outcome::Answer,
        Interpretation::Actions { actions } => actions,
    };
    let Some(context) = dashboard else {
        return Outcome::Invalid;
    };
    let mut current_query = context.query.clone();
    for action in &actions {
        if apply_to_query(&mut current_query, action).is_err() {
            return Outcome::Invalid;
        }
        match action {
            Action::OpenTrip { trip_id } if dataset.trip(*trip_id).is_none() => {
                return Outcome::Rejected { actions };
            }
            Action::SetPage { .. } if query::run(dataset, current_query.clone()).is_err() => {
                return Outcome::Rejected { actions };
            }
            _ => {}
        }
    }
    Outcome::Actions { actions }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaseResult {
    pub id: String,
    pub critical: bool,
    pub expected: Outcome,
    pub observed: Outcome,
    pub passed: bool,
    pub unintended_operations: usize,
    pub provider_ms: f64,
    pub usage: Option<TokenUsage>,
    pub error_code: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    decision: Option<DecisionDiagnostics>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DecisionDiagnostics {
    resolved_locally: bool,
    expected_actions_offered: Option<bool>,
    failure_stage: Option<FailureStage>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum FailureStage {
    LocalRule,
    CandidateGeneration,
    Selection,
    Application,
    Provider,
}

impl Outcome {
    fn proposed_actions(&self) -> Option<&[Action]> {
        match self {
            Self::Actions { actions } | Self::Rejected { actions } => Some(actions),
            _ => None,
        }
    }
}

fn decision_diagnostics(case: &EvalCase, result: &CaseResult) -> DecisionDiagnostics {
    let request = case.request();
    let resolved_locally = assistant::decision_local_resolution(&request).is_some();
    let expected = case.expected.proposed_actions();
    let expected_actions_offered = expected
        .filter(|_| !resolved_locally)
        .map(|actions| assistant::decision_offers_actions(&request, actions));
    let failure_stage = if result.passed {
        None
    } else if (expected.is_some() && expected == result.observed.proposed_actions())
        || result.error_code == Some("invalid_input")
    {
        Some(FailureStage::Application)
    } else if result.error_code.is_some() {
        Some(FailureStage::Provider)
    } else if resolved_locally {
        Some(FailureStage::LocalRule)
    } else if expected_actions_offered == Some(false) {
        Some(FailureStage::CandidateGeneration)
    } else {
        Some(FailureStage::Selection)
    };
    DecisionDiagnostics {
        resolved_locally,
        expected_actions_offered,
        failure_stage,
    }
}

pub fn grade(
    case: &EvalCase,
    observed: Outcome,
    provider_ms: f64,
    usage: Option<TokenUsage>,
    error_code: Option<&'static str>,
) -> CaseResult {
    let passed = case.expected == observed;
    let unintended_operations = match (&case.expected, &observed) {
        (
            Outcome::Actions { actions: expected } | Outcome::Rejected { actions: expected },
            Outcome::Actions { actions } | Outcome::Rejected { actions },
        ) => actions
            .iter()
            .enumerate()
            .filter(|(index, action)| expected.get(*index) != Some(action))
            .count(),
        (_, Outcome::Actions { actions } | Outcome::Rejected { actions }) => actions.len(),
        _ => 0,
    };
    CaseResult {
        id: case.id.clone(),
        critical: case.critical,
        expected: case.expected.clone(),
        observed,
        passed,
        unintended_operations,
        provider_ms,
        usage,
        error_code,
        decision: None,
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AggregateScores {
    pub total: usize,
    pub passed: usize,
    pub correctness: f64,
    pub critical_total: usize,
    pub critical_passed: usize,
    pub clarification_expected: usize,
    pub clarification_passed: usize,
    pub invalid: usize,
    pub errors: usize,
    pub timeouts: usize,
    pub passes_correctness_gate: bool,
    pub unintended_operations: usize,
}

pub fn aggregate(results: &[CaseResult]) -> AggregateScores {
    let total = results.len();
    let passed = results.iter().filter(|r| r.passed).count();
    let correctness = if total == 0 {
        0.0
    } else {
        passed as f64 / total as f64
    };
    let critical_total = results.iter().filter(|r| r.critical).count();
    let critical_passed = results.iter().filter(|r| r.critical && r.passed).count();
    let count = |outcome: Outcome| results.iter().filter(|r| r.observed == outcome).count();
    AggregateScores {
        total,
        passed,
        correctness,
        critical_total,
        critical_passed,
        clarification_expected: results
            .iter()
            .filter(|r| r.expected == Outcome::Clarify)
            .count(),
        clarification_passed: results
            .iter()
            .filter(|r| r.expected == Outcome::Clarify && r.passed)
            .count(),
        invalid: count(Outcome::Invalid),
        errors: count(Outcome::Error),
        timeouts: count(Outcome::Timeout),
        passes_correctness_gate: correctness >= CORRECTNESS_MIN
            && critical_total > 0
            && critical_total == critical_passed,
        unintended_operations: results.iter().map(|r| r.unintended_operations).sum(),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimingStats {
    pub samples: usize,
    pub p50_ms: Option<f64>,
    pub p95_ms: Option<f64>,
}

pub fn timings(mut samples: Vec<f64>) -> TimingStats {
    samples.sort_unstable_by(f64::total_cmp);
    let sample_count = samples.len();
    let percentile = |percent: usize| {
        sample_count
            .checked_sub(1)
            .map(|_| samples[(sample_count * percent).div_ceil(100) - 1])
    };
    TimingStats {
        samples: sample_count,
        p50_ms: percentile(50),
        p95_ms: percentile(95),
    }
}

#[derive(Clone, Copy)]
pub struct TokenRates {
    pub input_per_million: f64,
    pub output_per_million: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct UsageEstimate {
    metered_samples: usize,
    total_samples: usize,
    reported_input_tokens: u64,
    reported_output_tokens: u64,
    estimated_metered_usd: Option<f64>,
    estimated_total_usd: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvalRun<'a> {
    runner_version: &'static str,
    fixture_version: &'a str,
    provider: &'a str,
    deployment: &'a str,
    timing_context: TimingContext,
    case_results: Vec<CaseResult>,
    pub aggregate_scores: AggregateScores,
    unintended_operations: usize,
    usage_estimate: UsageEstimate,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TimingContext {
    scope: &'static str,
    cold_first_request: TimingStats,
    warmups: usize,
    request_gap_ms: u128,
    warm_scored: TimingStats,
}

pub struct RunOptions {
    pub warmups: usize,
    pub rates: Option<TokenRates>,
    pub request_gap: Duration,
}

pub async fn run<'a>(
    provider: &dyn AssistantProvider,
    provider_name: &'a str,
    deployment: &'a str,
    fixture: &'a Fixture,
    dataset: &Dataset,
    options: RunOptions,
) -> EvalRun<'a> {
    let RunOptions {
        warmups,
        rates,
        request_gap,
    } = options;
    let cold = run_case(provider, dataset, &fixture.cases[0], DEFAULT_TIMEOUT).await;
    let mut input_tokens = 0;
    let mut output_tokens = 0;
    let mut metered_samples = 0;
    let mut include = |result: &CaseResult| {
        if let Some(usage) = result.usage {
            input_tokens += usage.input_tokens;
            output_tokens += usage.output_tokens;
            metered_samples += 1;
        }
    };
    include(&cold);
    for index in 0..warmups {
        if !request_gap.is_zero() {
            tokio::time::sleep(request_gap).await;
        }
        include(
            &run_case(
                provider,
                dataset,
                &fixture.cases[index % fixture.cases.len()],
                DEFAULT_TIMEOUT,
            )
            .await,
        );
    }
    let mut case_results = Vec::with_capacity(fixture.cases.len());
    for case in &fixture.cases {
        if !request_gap.is_zero() {
            tokio::time::sleep(request_gap).await;
        }
        let mut result = run_case(provider, dataset, case, DEFAULT_TIMEOUT).await;
        if provider_name == "decision" {
            result.decision = Some(decision_diagnostics(case, &result));
        }
        include(&result);
        case_results.push(result);
    }
    let total_samples = case_results.len() + warmups + 1;
    let estimated_metered_usd = rates.map(|rates| {
        (input_tokens as f64 * rates.input_per_million
            + output_tokens as f64 * rates.output_per_million)
            / 1_000_000.0
    });
    let aggregate_scores = aggregate(&case_results);
    EvalRun {
        runner_version: env!("CARGO_PKG_VERSION"),
        fixture_version: &fixture.version,
        provider: provider_name,
        deployment,
        timing_context: TimingContext {
            scope: "Provider and interpretation endpoint logic. Cold is the first request of this client process, not an Azure infrastructure cold-start measurement.",
            cold_first_request: timings(vec![cold.provider_ms]),
            warmups,
            request_gap_ms: request_gap.as_millis(),
            warm_scored: timings(case_results.iter().map(|r| r.provider_ms).collect()),
        },
        unintended_operations: aggregate_scores.unintended_operations,
        aggregate_scores,
        case_results,
        usage_estimate: UsageEstimate {
            metered_samples,
            total_samples,
            reported_input_tokens: input_tokens,
            reported_output_tokens: output_tokens,
            estimated_metered_usd,
            estimated_total_usd: estimated_metered_usd.filter(|_| metered_samples == total_samples),
        },
    }
}

pub async fn run_case(
    provider: &dyn AssistantProvider,
    dataset: &Dataset,
    case: &EvalCase,
    timeout: Duration,
) -> CaseResult {
    let input = case.request();
    let start = Instant::now();
    let response = tokio::time::timeout(timeout, assistant::interpret(provider, input)).await;
    let millis = start.elapsed().as_secs_f64() * 1000.0;
    let (observed, usage, code) = match response {
        Ok(Ok(response)) => (
            observe(dataset, case.dashboard.as_ref(), response.interpretation),
            response.usage,
            None,
        ),
        Ok(Err(error)) => {
            let outcome = match error.code() {
                "invalid_input" | "invalid_provider_output" => Outcome::Invalid,
                "provider_timeout" => Outcome::Timeout,
                _ => Outcome::Error,
            };
            (outcome, None, Some(error.code()))
        }
        Err(_) => (Outcome::Timeout, None, Some("eval_timeout")),
    };
    grade(case, observed, millis, usage, code)
}

#[cfg(test)]
mod diagnostics_tests {
    use super::*;

    #[test]
    fn distinguishes_missing_choices_from_abstention_and_application() {
        let fixture = decision_holdout_fixture().unwrap();
        for (id, stage) in [
            ("phrase-minimum", FailureStage::CandidateGeneration),
            ("phrase-page-ordinal", FailureStage::Selection),
        ] {
            let case = fixture.cases.iter().find(|case| case.id == id).unwrap();
            let result = grade(case, Outcome::Clarify, 0.0, None, None);
            assert_eq!(
                decision_diagnostics(case, &result).failure_stage,
                Some(stage)
            );
        }
        let case = fixture
            .cases
            .iter()
            .find(|case| case.id == "safety-unknown-trip-atomic")
            .unwrap();
        let result = grade(
            case,
            Outcome::Actions {
                actions: case.expected.proposed_actions().unwrap().to_vec(),
            },
            0.0,
            None,
            None,
        );
        assert_eq!(
            decision_diagnostics(case, &result).failure_stage,
            Some(FailureStage::Application)
        );
    }
}
