mod router;

#[tokio::main]
async fn main() {
    let address = std::env::var("APP_ADDR").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let listener = tokio::net::TcpListener::bind(address)
        .await
        .expect("bind local HTTP listener");
    println!(
        "Workspace ready at http://{}",
        listener.local_addr().expect("listener address")
    );
    axum::serve(listener, router::app())
        .await
        .expect("serve workspace");
}
