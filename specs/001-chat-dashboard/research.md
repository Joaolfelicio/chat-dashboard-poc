# Research — Chat-attached dashboards v0.1

## HTTP QUERY and compatibility

**Decision** — Use the literal uppercase method with a JSON body. Serve the static build
and API from the same Axum origin. Demonstrate the first local browser check against
Axum directly. Use a Vite proxy for development only after checking it forwards QUERY.
Axum 0.8 lacks a QUERY method filter, so use a path-scoped handler that checks the
method before decoding the body. Use OpenAPI 3.2's native `query` key.

**Rationale** — QUERY is defined as safe and idempotent by RFC 10008. The same origin
avoids a browser preflight for this method. Node 26 LTS is the planned tooling line.
A local request-object check on this workspace's Node 26.13.1 recognized QUERY and
preserved the JSON body. That check did not cover the browser network path.

**Alternatives considered** — GraphQL and POST with JSON were discussed. Neither
addresses the PoC's chosen goal of validating HTTP QUERY. GET with a body is unsuitable
for browser Fetch.

**Evidence and remaining gate** — Envoy added HTTP/1 recognition in 1.40 and
documented that HTTP/2 could already forward the method. Azure does not document the
managed ingress version or commit to forwarding QUERY. Smoke-test negotiated HTTP/1.1
and HTTP/2 through the real Azure hostname and check the browser result. Archive any
failing response and whether it reached Rust. An ingress rejection blocks pilot release.

Sources: [RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html),
[Fetch](https://fetch.spec.whatwg.org/), [OpenAPI 3.2](https://spec.openapis.org/oas/v3.2),
[Axum method routing](https://docs.rs/axum/latest/axum/routing/method_routing/fn.any.html),
[Envoy 1.40](https://www.envoyproxy.io/docs/envoy/v1.40.0/version_history/v1.40/v1.40.0),
[Azure ingress](https://learn.microsoft.com/azure/container-apps/ingress-overview).

## Client state and shared controls

**Decision** — Use assistant-ui ExternalStoreRuntime as a UI adapter. Store session
state and suggestion origin in React. Use fill-draft suggestions and attach origin
metadata at Send. Route both UI and chat through the same action reducer and query code.

**Rationale** — Transcript, drawer, and dashboard must switch together. Revision checks
keep late requests scoped to the correct conversation. Draft-only suggestion metadata
requires explicit ownership in the app.

**Alternatives considered** — A second chat-owned state store and a hosted thread
service would add synchronization or persistence outside the agreed browser session.

Sources: [ExternalStoreRuntime](https://www.assistant-ui.com/docs/runtimes/custom/external-store),
[suggestion metadata](https://www.assistant-ui.com/docs/guides/suggestions#custom-metadata).

## Assistant model and eval

**Decision** — Keep a stub for PR validation. Use Foundry's `Microsoft-Decision-1.1`
as the first candidate for bounded actions. Its System One endpoint supports Entra
authentication. Resolve explicit IDs, dates, and text literals in Rust and ask for
clarification if they cannot be resolved. Compare with an available compact model
such as `gpt-5.4-nano` using strict structured outputs. Evaluate the same synthetic
contexts and grade the same validated action contract.

**Rationale** — Microsoft Decision returns typed choices or scores for bounded
questions. Exact text, date and numeric arguments, and action order still need
validation in code. The compact baseline can propose arguments in a structured
envelope. A valid schema cannot establish that those arguments match the user's
request. Measure correctness and cost alongside observed latency.

**Alternatives considered** — Two live models in the default path and a separate
eval platform add cost and complexity before we have evidence. A single repository
runner and one production model configuration suffice for the pilot.

**Remaining gate** — Record actual provider access, region, quota, pricing, and
data handling. Run the labeled cases and select the model before pilot deployment.
Unavailable candidates are recorded with the specific reason. Require all critical cases
and at least 90% overall on the labeled release run. The warm p95 target is 2.5 seconds
and the ceiling is 4 seconds. Measure cold starts separately.

Sources: [Microsoft-Decision-1.1 and Entra authentication](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision),
[Azure model capabilities](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/reasoning),
[Foundry model availability](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability).

## Delivery, identity, and telemetry

**Decision** — Deploy one Consumption Container App from Bicep via a main-only manual
GitHub Actions workflow. Use immutable image digests, Entra sign-in assigned to the project
owner, with an API check on the expected tenant and immutable owner ID, and a restricted
CI smoke identity. Prefer ACR Basic with managed-identity
image pulls if its recurring charge fits the budget. Use one Cosmos DB for NoSQL
database for trips and adoption, with separate containers and scoped data-plane roles.
All Azure service calls use managed identity. Use dedicated user-assigned identities for
app runtime and image pulls. GitHub-hosted jobs use OIDC federation to separate
user-assigned identities for deploy and read-only smoke checks.

**Rationale** — One app preserves same-origin behavior. ACR supports credential-free
runtime pulls with managed identity. A single database provides queryable persistence
for both domain data and adoption. Keep raw prompts and filter values out of adoption.

**Alternatives considered** — Private GHCR avoids an ACR fixed fee but requires a
package-read credential for pulls outside GitHub Actions. That would fall outside the
managed-identity image-pull design. Structured stdout plus
log aggregation has lower application complexity but weaker delivery and dedup
guarantees.

**Remaining gate** — Verify region and quota before provisioning. Estimate Azure infrastructure,
storage, logging, and expected model use against the US$10/month budget. Document how
to check actual spend. Bootstrap GitHub OIDC and its initial role grant with the actual repository subject. Scope deployment
and any role-assignment permissions to the roles and pilot resources required. The
GitHub workflow manages app resources after bootstrap. Validate the smoke app role
explicitly, keep it read-only, and verify signed-out visitors and other signed-in
accounts are denied.

Sources: [Azure Bicep deployment](https://learn.microsoft.com/azure/azure-resource-manager/bicep/deploy-github-actions),
[GitHub Azure OIDC](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-azure),
[Container Apps billing](https://learn.microsoft.com/azure/container-apps/billing),
[managed-identity pulls](https://learn.microsoft.com/azure/container-apps/managed-identity-image-pull),
[ACR pricing](https://azure.microsoft.com/en-us/pricing/details/container-registry/),
[Entra app authentication](https://learn.microsoft.com/azure/container-apps/authentication-entra),
[Container Apps managed identity](https://learn.microsoft.com/azure/container-apps/managed-identity),
[GitHub OIDC federation to managed identities](https://learn.microsoft.com/azure/developer/github/connect-from-azure-openid-connect),
[Azure OpenAI managed identity](https://learn.microsoft.com/azure/ai-foundry/openai/how-to/managed-identity).

## Queryable persistence on Azure

**Decision** — Use single-region Azure Cosmos DB for NoSQL with provisioned shared
throughput, consistent indexing of all application properties, and composite indexes
for the duration sorts. The Rust SDK queries the cloud containers. The deploy workflow
provisions them and seeds trips. App, seed, and report identities receive only the
needed Cosmos DB data-plane permissions.

**Rationale** — The owner wants to query both the sample data and pilot interactions by
their properties. Cosmos DB indexes document properties automatically, including new
ones under the default policy. Keeping the public query contract typed and allowlisted
lets the dashboard support just its designed controls. It preserves ad hoc database
queries for the owner.

**Alternatives considered** — Azure Table Storage offers cheap persistence but indexes
partition and row keys only. Azure SQL Database offers flexible SQL and a free option
with different availability and compute behavior. Keep it as a candidate if Cosmos DB
eligibility or the cost check blocks the selected design.

**Remaining gate** — Verify free-tier eligibility before creating an account. The Cosmos
DB free tier must be enabled at account creation, is limited to one account per
subscription, and includes up to 1,000 RU/s and 25 GB for eligible provisioned accounts.
Use one region and check the selected shared throughput and storage against the
US$10/month total budget. If the subscription's free-tier slot is unavailable, compare a
costed alternative before provisioning. Verify query charges and latency during the pilot.

Sources: [Cosmos DB free tier](https://learn.microsoft.com/azure/cosmos-db/free-tier),
[Cosmos DB indexing](https://learn.microsoft.com/azure/cosmos-db/index-overview),
[composite indexes](https://learn.microsoft.com/azure/cosmos-db/nosql/how-to-manage-indexing-policy),
[Rust SDK](https://learn.microsoft.com/azure/cosmos-db/quickstart-rust),
[Azure Table query design](https://learn.microsoft.com/azure/storage/tables/table-storage-design-for-query),
[Azure SQL Database free offer](https://learn.microsoft.com/azure/azure-sql/database/free-offer).

## Browser and device coverage

**Decision** — Run Playwright on desktop Chromium and an iPhone-sized WebKit profile
with the stub. Use automated accessibility scans and explicit keyboard and drawer-focus
checks. Run the primary flow on physical iPhone Safari before pilot acceptance.

**Rationale** — Browser automation covers the real method and routes. Playwright's
WebKit build and an emulated viewport cannot verify a real Safari software keyboard.

**Alternatives considered** — HTTP-only integration tests and screenshot review are
useful alongside browser tests. Neither can prove the method travels from browser to
server or that chat and dashboard state remain coordinated.

Source: [Playwright browser coverage](https://playwright.dev/docs/browsers#webkit).
