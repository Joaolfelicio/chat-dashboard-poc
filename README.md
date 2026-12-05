# AI Assistant Chat with Dashboards

A proof of concept for an AI assistant chat that can explore an interactive
dashboard attached to a conversation. Start a chat, pick a dashboard, and use
plain language or dashboard controls to change the same view.

## Try it locally

Use the Node and Rust versions in `.node-version` and `rust-toolchain.toml`.
From the repository root, install the frontend dependencies, build the React
app, and start the Rust API.

```sh
npm --prefix frontend ci
npm --prefix frontend run build
ASSISTANT_PROVIDER=stub cargo run --locked --manifest-path backend/Cargo.toml
```

Open [localhost:8080](http://127.0.0.1:8080), start a new chat, then choose
**Dashboards → Bike-share trips**. Try **Show weekend rides from downtown
stations in June**, **Switch to bars**, or **Open trip #984**. Suggestion pills
put editable prompts in the composer.

The local demo uses 996 synthetic trips and a deterministic assistant. It
works without an Azure account or API key.

## How it works

- React keeps the dashboard, transcript, and filters together for each chat.
- The Rust assistant endpoint turns a message into validated dashboard
  actions. The frontend uses HTTP `QUERY` to fetch data for the resulting view.
- The dashboard includes summary cards, charts, a paginated trip table, and
  a trip details panel. The app records whether each committed interaction
  came from chat or the dashboard controls.
- The Foundry evaluation compares a Microsoft Decision classifier with a
  compact structured-output model. PR checks use the local assistant stub.

See the [developer quickstart](specs/001-chat-dashboard/quickstart.md) for setup,
the [evaluation index](specs/001-chat-dashboard/evals.md) for suites and results,
and the [Decision tree](specs/001-chat-dashboard/decision-tree.md) for the chat
request flow.
