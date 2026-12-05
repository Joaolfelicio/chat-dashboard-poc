use chat_dashboard::{router, trips::fixture::FixtureRepository};
use std::sync::Arc;

#[tokio::main]
async fn main() {
    let provider = std::env::var("ASSISTANT_PROVIDER").unwrap_or_else(|_| "stub".into());
    assert_eq!(
        provider, "stub",
        "Only the local stub is available in this build"
    );
    let address = std::env::var("APP_ADDR").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let listener = tokio::net::TcpListener::bind(address)
        .await
        .expect("bind local HTTP listener");
    println!(
        "Workspace ready at http://{}",
        listener.local_addr().expect("listener address")
    );
    let fixture = FixtureRepository::load().expect("load bike-share fixture");
    axum::serve(listener, router::local_app(Arc::new(fixture)))
        .await
        .expect("serve workspace");
}
