use chat_dashboard::{
    assistant::config::ProviderConfig,
    eval::{
        RunOptions, decision_context_fixture, decision_fresh_fixture, decision_holdout_fixture,
        frozen_fixture, product_regression_fixture, run,
    },
    trips::fixture::FixtureRepository,
};
use std::time::Duration;

enum Suite {
    Baseline,
    DecisionHoldout,
    DecisionFresh,
    DecisionContext,
    ProductRegression,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut require_pass = false;
    let mut suite = Suite::Baseline;
    for flag in std::env::args().skip(1) {
        match flag.as_str() {
            "--require-pass" if !require_pass => require_pass = true,
            "--decision-holdout" if matches!(suite, Suite::Baseline) => {
                suite = Suite::DecisionHoldout
            }
            "--decision-fresh" if matches!(suite, Suite::Baseline) => suite = Suite::DecisionFresh,
            "--product-regression" if matches!(suite, Suite::Baseline) => {
                suite = Suite::ProductRegression
            }
            "--decision-context" if matches!(suite, Suite::Baseline) => {
                suite = Suite::DecisionContext
            }
            _ => {
                return Err(
                    "Usage: eval [--require-pass] [--decision-holdout | --decision-fresh | --decision-context | --product-regression]".into(),
                );
            }
        }
    }
    let config = ProviderConfig::from_environment()?;
    if !matches!(suite, Suite::Baseline | Suite::ProductRegression) && config.name != "decision" {
        return Err("The Decision suites require ASSISTANT_PROVIDER=decision".into());
    }
    let fixture = match suite {
        Suite::Baseline => frozen_fixture()?,
        Suite::DecisionHoldout => decision_holdout_fixture()?,
        Suite::DecisionFresh => decision_fresh_fixture()?,
        Suite::DecisionContext => decision_context_fixture()?,
        Suite::ProductRegression => product_regression_fixture()?,
    };
    let repository = FixtureRepository::load()?;
    let request_gap = if config.name == "stub" {
        Duration::ZERO
    } else {
        Duration::from_secs(5)
    };
    let report = run(
        config.provider.as_ref(),
        &config.name,
        &config.deployment,
        &fixture,
        repository.dataset()?,
        RunOptions {
            warmups: 2,
            rates: config.rates,
            request_gap,
        },
    )
    .await;
    println!("{}", serde_json::to_string_pretty(&report)?);
    if require_pass && !report.aggregate_scores.passes_correctness_gate {
        return Err("The evaluation correctness gate failed".into());
    }
    Ok(())
}
