use chat_dashboard::{
    assistant::config::ProviderConfig,
    eval::{frozen_fixture, run},
    trips::{TripRepository, fixture::FixtureRepository},
};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let require_pass = match std::env::args().skip(1).collect::<Vec<_>>().as_slice() {
        [] => false,
        [flag] if flag == "--require-pass" => true,
        _ => return Err("Usage: eval [--require-pass]".into()),
    };
    let config = ProviderConfig::from_environment()?;
    let fixture = frozen_fixture()?;
    let repository = FixtureRepository::load()?;
    let report = run(
        config.provider.as_ref(),
        &config.name,
        &config.deployment,
        &fixture,
        repository.dataset()?,
        2,
        config.rates,
    )
    .await;
    println!("{}", serde_json::to_string_pretty(&report)?);
    if require_pass && !report.aggregate_scores.passes_correctness_gate {
        return Err("The evaluation correctness gate failed".into());
    }
    Ok(())
}
