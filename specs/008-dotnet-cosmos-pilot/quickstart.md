# Verify and stage the C# pilot runtime

Run the .NET transport checks and the port suite from the repository root.

```sh
dotnet run --project backend-dotnet-tests
npm --prefix e2e exec -- playwright test --config e2e/port.config.ts
```

The transport tests verify parameterized Cosmos filters, numbered table
pages, continuation tokens, trip point reads, and recovery from incomplete
assistant snapshot loads. The pilot HTTP test covers missing authentication,
owner access, the read-only smoke identity, and benchmark host restrictions.
The test supplies synthetic Entra principals and stops before any Azure data
call. The current [pilot runbook](../../infra/README.md) describes the separate
release and hosted benchmark gates.

## Runtime

`APP_MODE=pilot` uses the existing Container Apps identity, Cosmos database
and partition settings, Foundry deployment, and pilot access settings listed
in [the app template](../../infra/app.bicep). The runtime requires the
configured Azure ingress to validate Entra authentication before forwarding
requests. The ingress supplies the [client principal
header](https://learn.microsoft.com/en-us/azure/container-apps/authentication).
The host check uses the benchmark label's exact hostname.

For a table-only dashboard request, the app forwards a parameterized
`OFFSET` and `LIMIT` to Cosmos. For a full dashboard it renders metrics and
widgets from all matching results, following the Cosmos [REST query
continuation](https://learn.microsoft.com/en-us/rest/api/cosmos-db/query-documents).
The assistant loads the versioned immutable dataset on its first dashboard
turn and reuses it for ranked answers and trip lookups until the replica
restarts. Trip details and readiness use point reads.

`APP_MODE=local` uses the fixture and remains the default.
`APP_MODE=hold` serves only readiness. Routing the staged pilot candidate and
running the production-shaped CI benchmark are release work.
