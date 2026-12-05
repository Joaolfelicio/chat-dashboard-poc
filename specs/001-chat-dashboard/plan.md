# Implementation Plan — Chat-attached dashboards v0.1

**Feature**: `001-chat-dashboard` | **Delivery branch**: `main` | **Date**: 2026-12-04

**Input**: [Approved feature spec](spec.md), [planning inputs](planning-inputs.md), and [constitution](../../.specify/memory/constitution.md).

## Summary

Build a responsive React chat workspace that can attach a bike-share dashboard. The browser
owns per-chat state. Rust serves dashboard data and trip details from Azure Cosmos DB for NoSQL in the hosted
pilot and returns validated assistant interpretations. The same browser controller applies direct and chat actions. Deliver a local
demo with a deterministic stub, compare real model candidates, and deploy the pilot to Azure
through GitHub Actions.

## Technical Context

| Area | Decision |
| --- | --- |
| Browser | TypeScript, React, Vite, Node 26 LTS, and assistant-ui ExternalStoreRuntime. The React store owns the thread transcript, draft, pending actions, and dashboard state. Use accessible React controls and charts with visible labels and summaries. |
| Service | Stable Rust with Axum, Tokio, and Serde. Use the Azure Cosmos DB SDK for the hosted data adapters. The Rust service serves compiled frontend assets in production. Local development may use a Vite same-origin proxy. |
| Data | Persist the 996 trips and pilot adoption events in separate Azure Cosmos DB for NoSQL containers in one database. Index all application properties. Local and PR runs use the same versioned fixture and an in-memory adoption sink. Chat state uses tab-scoped browser session storage. |
| API | Literal, same-origin HTTP `QUERY /api/dashboard` with JSON. Use separate endpoints for interpretation, trip details, adoption, and readiness. See the [HTTP contract](contracts/http.md). |
| Testing | Rust and TypeScript unit tests, real API integration and contract checks, Playwright Chromium and WebKit, accessibility checks, a real iPhone Safari run, and an authenticated deployed smoke test. Run live model evals separately. |
| Release | One Linux container on Azure Container Apps Consumption. Azure services authenticate to each other with scoped managed identities. Azure Bicep and GitHub Actions provision and deploy the pilot. Only the project owner can use the hosted app interactively. A separate identity can run read-only deployment checks. |
| Scale | One template, one fixture, a small pilot audience, and one deployed model configuration at a time. Horizontal replication requires no shared conversation state. |
| Performance | Target 2.5 s for warm p95 Send-to-applied-view, with 4 s as the highest acceptable warm p95. A 300 ms warm p95 dashboard read is a planning target. Use a representative connection and report provider, API, rendering, and cold starts separately. |

Pin the supported toolchains and dependencies when implementation starts. A failed `QUERY`
compatibility check blocks the relevant milestone. Keep the method decision explicit if a
host requires a change. Model selection and live spend remain gated by the eval results and
pilot cost review.

## Constitution Check

| Principle | Before research | After design |
| --- | --- | --- |
| I. Chat-first exploration | Pass. Keep chat suggestions and direct controls. | Both paths share action reduction and loading. Equivalent filters are checked in integration and Playwright. |
| II. Conversation-owned dashboards | Pass. One optional dashboard per chat. | State is keyed by chat, with revision checks for late or stale actions. |
| III. Validate dashboard actions | Pass. Validate action types and fields. | Rust validates proposals, the browser commits after successful reads, and QUERY has a read-only contract. |
| IV. Responsive by design | Pass. Phone and desktop are in scope. | Chromium and WebKit flows plus real iPhone Safari verify layouts and focus. |
| V. Verify the pilot with evidence | Pass. Stub, live evals, and deployment are separate milestones. | Each has its own gate and evidence. The eval compares a native typed decision model with a compact Foundry baseline. |

## Project Structure

### Documentation

```text
specs/001-chat-dashboard/
├── spec.md
├── planning-inputs.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── http.md
    └── openapi.yaml
```

### Source Code

```text
frontend/       React workspace, assistant-ui adapter, dashboard, direct controls and tests
backend/        Rust API, fixture and Cosmos DB repositories, provider adapters, tests
fixtures/       Versioned synthetic trips and labeled eval cases
e2e/            Playwright demo scenarios and browser projects
infra/          Bicep, deployment seed, and smoke checks
.github/workflows/
                PR verification, pilot deployment, and on-demand live eval
Dockerfile      Single release image with Rust service and compiled frontend assets
```

The two application packages ship as one container. Keep the canonical interface in
[OpenAPI](contracts/openapi.yaml) and check Rust and TypeScript payloads against it. Keep
the fixture and model cases versioned beside the tests.

## Milestones

### 1. Local demo

First prove browser `QUERY` through the proposed local path using Chromium and WebKit.
Then deliver the fixture-backed dashboard, manual and chat actions, trip drawer, per-chat
restoration, responsive controls, and source attribution through the local sink. Include a
repeatable demo on 14-inch and 16-inch laptop window sizes and a desktop size, plus the
mobile-browser flow and physical iPhone Safari check. GitHub PR checks use the stub and no
provider credentials. Preserve the data fixture and acceptance results from the reviewed design.

### 2. Model evaluation

Use `Microsoft-Decision-1.1` in Foundry as the first choice for typed decisions. Compare it
with an available compact Foundry structured-output baseline such as `gpt-5.4-nano`.
Both adapters return the same validated Rust action types. Test whether the decision model
can interpret bounded actions reliably while Rust handles exact IDs, dates, numeric arguments,
and explicit text. Ask for clarification when the intended change or arguments are unclear.

Start with 25–40 labeled cases and score outputs deterministically against expected ordered
actions or clarification. Compare correctness, unintended changes, warm and cold latency,
and cost per successful interaction. Require all critical cases and at least 90% overall
correctness on the labeled release run. Fix the case suite, candidate configuration, and
critical tags before the run. Mark the demo's filtering, ordered sort and page, chart mode,
and trip lookup cases critical, along with ambiguous and invalid requests that must preserve
state. Count all attempted cases, including errors and timeouts. Report diagnostic reruns
separately. Keep live runs separate from PR checks.

Before provisioning any eval resources, verify candidate access, region, quota, and
data handling and review the total evaluation-month cost estimate against US$10. Prepare
Foundry inference access for the eval workflow through a dedicated OIDC-federated managed
identity and for the project owner's Entra user in the pre-pilot browser run. Use a
loopback-only copy of the local demo with the real adapter and the same synthetic fixture
for each candidate. Run the same browser scenarios over a representative connection.
Record the browser, network conditions, warm-up, and sample count. Measure warm p50 and p95
from Send to the committed view, and record a separate cold run. Break out provider, data
fetch, and rendering timings. Prefer the typed decision model if it meets the correctness,
latency, and US$10/month gates. If it fails, report why and review the qualifying baseline
before selecting a single model.

### 3. Azure pilot

Deploy Bicep and the release image from a main-only GitHub Actions workflow. After a one-time
OIDC bootstrap, the workflow manages application resources. Start at zero minimum replicas
and one maximum replica for the small pilot. Allow only the owner's tenant and immutable
Entra account ID. Authorize the smoke identity only on the read-only dashboard API. Bound
request size and duration.

Bicep provisions Cosmos DB for NoSQL with separate indexed containers for trips and adoption.
The workflow seeds and verifies the versioned trip dataset before promoting the new app
revision. The hosted API queries Cosmos DB at request time for dashboard results and trip
details. Before provisioning, verify free-tier availability and price Cosmos DB, registry,
compute, logging, and model usage against US$10/month. Start the estimate with one owner,
200 chat sends per month, and up to 300 live-eval model calls in the evaluation month. Use
measured tokens per call and expected request, runtime, storage, and log volumes. Update the
assumptions with pilot usage. Review month-to-date Actual cost in
[Azure Cost Analysis](https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/customize-cost-analysis-views)
weekly and after live evals, including any charges billed outside the pilot resource group.

Keep the last verified revision serving while the candidate passes authenticated smoke checks
using [Container Apps revision traffic routing](https://learn.microsoft.com/azure/container-apps/revisions).
For an existing pilot, a failed seed or pre-promotion smoke leaves the verified revision and
dataset active. If the post-promotion smoke fails on the pilot URL, restore traffic to the
previous revision. Keep its dataset available and preserve adoption events on either path.
On the first deployment, a failed gate leaves the pilot unpublished. Before promotion,
the owner repeats the Send-to-commit check on the candidate revision with hosted Cosmos
DB and the selected model. The 4-second warm p95 ceiling applies to this check. The
deployment smoke identity remains limited to the read-only dashboard route.

Verify HTTPS, readiness, and literal `QUERY` against the seeded database through Azure ingress.
Check all defined filter and sort combinations with representative fixture cases, query a
persisted detail field other than an ID, and confirm signed-out visitors and other signed-in
accounts are denied. Check one manual and one chat action in the deduplicated report, then
redeploy and verify that both trips and adoption events are still queryable.

### Azure identity and access

Use managed identity for every Azure service-to-service call. Define role assignments in
Bicep. Hosted code explicitly selects its runtime identity and authenticates with Microsoft
Entra tokens. Azure data-plane keys, shared connection strings, registry passwords, and
long-lived CI client secrets are outside the design. Disable local/key authentication
where the selected service supports it.

| Path | Identity and permissions |
| --- | --- |
| Container Apps platform → Azure Container Registry | Dedicated user-assigned pull identity with read-only image access. Keep it unavailable to application code where supported. |
| Rust → Cosmos DB | Runtime user-assigned identity with data-plane read access to trips and create/read access to adoption events for deduplication. The app cannot seed, replace, or delete trip data. |
| Rust → Microsoft Foundry model endpoint | Runtime identity with scoped inference access on the selected Azure resource. |
| GitHub Actions → Azure deployment and trip seed | GitHub OIDC federates to a dedicated user-assigned managed identity. Use scoped provisioning and registry push permissions plus trip-container seed access. |
| GitHub Actions → hosted API smoke check | Separate OIDC-federated managed identity with only the app's read-only smoke role. |
| GitHub Actions → pre-pilot Foundry eval | Separate OIDC-federated managed identity with inference access scoped to the candidate deployments or their Azure resources. |

The project owner's browser signs in with Microsoft Entra as a user in the hosted pilot.
The pre-pilot browser run uses the owner's scoped Entra credentials in the loopback Rust
API. The deployed app uses its runtime managed identity for the selected model endpoint.

## Verification Coverage

| Scope | Evidence to produce |
| --- | --- |
| FR-001 through FR-005, SC-001 through SC-003 | Fixture-backed API and Playwright checks, then verify equivalent results from hosted Cosmos DB filters, including stable sort ties and paging. |
| FR-006 and FR-007, SC-004 and SC-006 | Clarification, no-change error, and trip drawer parity checks. |
| FR-008 and FR-009, SC-005 | Late-response isolation, laptop and desktop layouts, and iPhone Safari including the keyboard. |
| FR-010 and SC-007 | One successful event per eligible action and deduplication after a retry. |
| SC-008 and SC-011 | Candidate comparison, correctness, cost, and Send-to-applied-view timing. |
| FR-011, SC-009 and SC-010 | Owner-only access, read-only managed-identity smoke checks, Azure dependency access through scoped managed identities, and a reviewed estimate within US$10/month with an actual-spend check. |

## Complexity Tracking

No constitutional exceptions. One hosted database covers queryable trip data and durable
adoption reports. The fixture remains the local test source and deployment seed. Chat state
stays in the browser tab.
