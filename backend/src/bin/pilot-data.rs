use std::env;

use chat_dashboard::{
    analytics::{cosmos::CosmosAdoption, report::ReportWindow},
    cosmos::CosmosClient,
    pilot_data::{operational_report, seed_trips},
};
use chrono::DateTime;

fn setting(name: &str) -> Result<String, String> {
    env::var(name).map_err(|_| format!("Missing {name}"))
}

#[tokio::main]
async fn main() {
    if let Err(error) = run().await {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), String> {
    let args: Vec<_> = env::args().skip(1).collect();
    let endpoint = setting("COSMOS_ENDPOINT")?
        .parse()
        .map_err(|_| "Invalid COSMOS_ENDPOINT")?;
    let database = setting("COSMOS_DATABASE")?;
    let client = CosmosClient::for_operator(endpoint, &setting("PILOT_COSMOS_TOKEN")?)?;

    match args.as_slice() {
        [command] if command == "seed" => {
            let report = seed_trips(&client, &database).await?;
            println!(
                "{}",
                serde_json::to_string_pretty(&report).map_err(|err| err.to_string())?
            );
        }
        [command, from, to] if command == "report" => {
            let from = DateTime::parse_from_rfc3339(from).map_err(|_| "Use an RFC 3339 start")?;
            let to = DateTime::parse_from_rfc3339(to).map_err(|_| "Use an RFC 3339 end")?;
            let window = ReportWindow::between(from, to).map_err(|err| err.to_string())?;
            let events = CosmosAdoption::new(client, database, setting("PILOT_ID")?)
                .events(window)
                .await
                .map_err(|err| err.to_string())?;
            let report = operational_report(&events);
            println!(
                "{}",
                serde_json::to_string_pretty(&report).map_err(|err| err.to_string())?
            );
        }
        _ => {
            return Err(
                "Use pilot-data seed or pilot-data report <from-inclusive> <to-exclusive>".into(),
            );
        }
    }
    Ok(())
}
