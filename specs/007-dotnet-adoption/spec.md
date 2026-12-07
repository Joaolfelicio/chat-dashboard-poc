# Feature specification — C# adoption logging and managed identity

**Feature**: `007-dotnet-adoption`
**Parent milestone**: [Dashboard backend port](../002-dotnet-backend-port/spec.md)

## User scenarios and testing

- The dashboard records a completed interaction as UI or chat, including
  suggestion attribution where applicable. A replay of the same interaction
  stays a single event. Changing the metadata for that ID produces a conflict.
- An operator can query the existing Cosmos adoption documents and run the
  existing report. Local runs can inspect adoption without Azure.
- A hosted C# process can use the configured Container Apps managed identity
  to get separate, refreshable Cosmos and Foundry credentials.

## Requirements

- Preserve the interaction endpoint and document schema, including the
  configured pilot partition, canonical UTC event timestamps, and the current
  six action kinds. Reject unknown fields and never record prompts, raw filter
  values, or credentials.
- Use Cosmos create with point-read verification on conflict. Return a
  retryable error after a bounded transient failure.
- Keep the HTTP report route limited to memory-backed local development. The
  existing owner command continues to report from Cosmos.
- Preserve the federated, request-capped Decision eval flow and add a
  distinct managed identity mode. Use one identity client to cache tokens
  separately by service and refresh them before expiry.

## Success criteria

- The Rust reference and C# route pass the shared adoption HTTP checks.
- Chromium and WebKit exercise UI/chat attribution and retry with the C# app.
- Offline HTTP transport tests verify the identity and Cosmos contracts,
  document replay, failure behavior, and managed Decision credentials.

This slice prepares the runtime adapters. Staging behind the pilot access
controls, Cosmos trip reads, and Azure routing belong to the deployment work.
