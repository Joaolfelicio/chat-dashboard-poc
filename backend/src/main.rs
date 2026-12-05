use chat_dashboard::{
    assistant::config::ProviderConfig, router, trips::fixture::FixtureRepository,
};
use std::sync::Arc;

#[tokio::main]
async fn main() {
    let provider = ProviderConfig::from_environment().expect("valid assistant configuration");
    let address = std::env::var("APP_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8080".into())
        .parse::<std::net::SocketAddr>()
        .expect("valid APP_ADDR socket address");
    assert!(
        provider.name == "stub" || address.ip().is_loopback(),
        "Live model eval server must bind to loopback"
    );
    let listener = tokio::net::TcpListener::bind(address)
        .await
        .expect("bind local HTTP listener");
    println!(
        "Workspace ready at http://{}",
        listener.local_addr().expect("listener address")
    );
    let fixture = FixtureRepository::load().expect("load bike-share fixture");
    axum::serve(
        listener,
        router::app_with_provider(Arc::new(fixture), provider.provider),
    )
    .await
    .expect("serve workspace");
}
