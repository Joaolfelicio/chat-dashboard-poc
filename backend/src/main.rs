use std::{env, net::SocketAddr, sync::Arc};

use axum::Router;
use chat_dashboard::{
    analytics::cosmos::CosmosAdoption,
    assistant::config::ProviderConfig,
    auth::OwnerAccess,
    cosmos::{CosmosClient, ManagedIdentity},
    router,
    trips::{cosmos::CosmosTrips, fixture::FixtureRepository},
};
use uuid::Uuid;

#[tokio::main]
async fn main() {
    let address = env::var("APP_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8080".into())
        .parse::<SocketAddr>()
        .expect("valid APP_ADDR socket address");
    let mode = env::var("APP_MODE").unwrap_or_else(|_| "local".into());
    let app = match mode.as_str() {
        "hold" => router::hold_app(),
        "pilot" => {
            pilot_app().unwrap_or_else(|error| panic!("Invalid pilot configuration: {error}"))
        }
        "local" => {
            let provider =
                ProviderConfig::from_environment().expect("valid assistant configuration");
            assert!(
                provider.name == "stub" || address.ip().is_loopback(),
                "Live model eval server must bind to loopback"
            );
            let fixture = FixtureRepository::load().expect("load bike-share fixture");
            router::app_with_provider(Arc::new(fixture), provider.provider)
        }
        _ => panic!("APP_MODE must be local, hold, or pilot"),
    };
    let listener = tokio::net::TcpListener::bind(address)
        .await
        .expect("bind HTTP listener");
    println!(
        "Workspace ready at http://{}",
        listener.local_addr().expect("listener address")
    );
    axum::serve(listener, app).await.expect("serve workspace");
}

fn setting(name: &str) -> Result<String, String> {
    env::var(name)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| format!("Missing {name}"))
}

fn uuid_setting(name: &str) -> Result<Uuid, String> {
    setting(name)?
        .parse()
        .map_err(|_| format!("Invalid {name}"))
}

fn pilot_app() -> Result<Router, String> {
    let access = OwnerAccess::new(
        uuid_setting("PILOT_TENANT_ID")?,
        uuid_setting("PILOT_OWNER_OBJECT_ID")?,
        uuid_setting("PILOT_SMOKE_OBJECT_ID")?,
        uuid_setting("PILOT_BENCHMARK_OBJECT_ID")?,
        setting("PILOT_BENCHMARK_HOST")?,
    )?;
    let identity = Arc::new(ManagedIdentity::new(
        setting("IDENTITY_ENDPOINT")?
            .parse()
            .map_err(|_| "Invalid IDENTITY_ENDPOINT")?,
        &setting("IDENTITY_HEADER")?,
        uuid_setting("AZURE_CLIENT_ID")?,
    )?);
    let database = setting("COSMOS_DATABASE")?;
    let cosmos = CosmosClient::new(
        setting("COSMOS_ENDPOINT")?
            .parse()
            .map_err(|_| "Invalid COSMOS_ENDPOINT")?,
        identity.clone(),
    )?;
    let assistant = ProviderConfig::hosted_decision(identity)?;
    let trips =
        CosmosTrips::new(cosmos.clone(), database.clone()).map_err(|error| error.to_string())?;
    let adoption = CosmosAdoption::new(cosmos, database, setting("PILOT_ID")?);
    Ok(router::hosted_app(
        Arc::new(trips),
        assistant,
        Arc::new(adoption),
        access,
    ))
}
