# Verify the C# adoption slice

From the repository root, use .NET 10 and the existing Rust, Node.js, and
Playwright toolchains.

```sh
dotnet run --project backend-dotnet-tests
npm --prefix e2e exec -- playwright test --config e2e/port.config.ts
```

The API defaults to memory-backed adoption. The shared contract tests
exercise event creation, duplicate handling, privacy validation, and a
date-bounded report. The same adoption browser tests run against the C# API in
Chromium and WebKit, including retried UI and chat interactions.

## Azure runtime settings

The deployment milestone can enable the Azure adapters independently.
These settings match the existing Cosmos and Foundry resources.

| Setting | Purpose |
| --- | --- |
| `ADOPTION_STORE=cosmos` | Write to the existing `adoption` container and omit the local report route. |
| `COSMOS_ENDPOINT`, `COSMOS_DATABASE`, `PILOT_ID` | Target the existing account, database, and partition. |
| `ASSISTANT_PROVIDER=decision-managed` | Acquire Foundry credentials from the Container Apps identity endpoint. |
| `FOUNDRY_ENDPOINT`, `FOUNDRY_DEPLOYMENT` | Target the existing Decision deployment. |
| `AZURE_CLIENT_ID` | Select the existing user-assigned runtime identity. Azure supplies `IDENTITY_ENDPOINT` and `IDENTITY_HEADER`. |

The required runtime permissions are already described in the [pilot
runbook](../../infra/README.md). The managed identity obtains separate,
short-lived tokens for [Cosmos DB](https://learn.microsoft.com/en-us/rest/api/documentdb/common-documentdb-rest-request-headers)
and Foundry through the [Container Apps identity endpoint](https://learn.microsoft.com/en-us/azure/container-apps/managed-identity).
Operators continue to use `infra/report-adoption.sh` for persisted events.
The `decision` setting remains the bounded evaluation path for GitHub Actions.
