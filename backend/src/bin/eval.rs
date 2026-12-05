use chat_dashboard::{
    assistant::Stub,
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
    let fixture = frozen_fixture()?;
    let repository = FixtureRepository::load()?;
    let report = run(
        &Stub,
        "stub",
        "local",
        &fixture,
        repository.dataset()?,
        2,
        None,
    )
    .await;
    println!("{}", serde_json::to_string_pretty(&report)?);
    if require_pass && !report.aggregate_scores.passes_correctness_gate {
        return Err("The evaluation correctness gate failed".into());
    }
    Ok(())
}
