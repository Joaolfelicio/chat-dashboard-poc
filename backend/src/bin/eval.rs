use chat_dashboard::{
    assistant::config::ProviderConfig,
    eval::{RunOptions, decision_holdout_fixture, frozen_fixture, run},
    trips::{TripRepository, fixture::FixtureRepository},
};
use std::time::Duration;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut require_pass = false;
    let mut decision_holdout = false;
    for flag in std::env::args().skip(1) {
        match flag.as_str() {
            "--require-pass" if !require_pass => require_pass = true,
            "--decision-holdout" if !decision_holdout => decision_holdout = true,
            _ => return Err("Usage: eval [--require-pass] [--decision-holdout]".into()),
        }
    }
    let config = ProviderConfig::from_environment()?;
    let fixture = if decision_holdout {
        if config.name != "decision" {
            return Err("The Decision holdout requires ASSISTANT_PROVIDER=decision".into());
        }
        decision_holdout_fixture()?
    } else {
        frozen_fixture()?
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
