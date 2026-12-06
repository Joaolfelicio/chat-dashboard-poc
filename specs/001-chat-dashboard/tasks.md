---
description: "Implementation tasks for chat-attached dashboards v0.1"
---

# Tasks: Chat-attached dashboards v0.1

**Input**: [Feature spec](spec.md), [implementation plan](plan.md), [data model](data-model.md), [research](research.md), [HTTP contract](contracts/http.md), [OpenAPI](contracts/openapi.yaml), and [quickstart](quickstart.md).

**Format**: `- [ ] Tnnn [P] [USn] Description with path`. `[P]` denotes tasks that can proceed independently of each other within the listed group once their prerequisites are met. Paths are relative to the repository root. The design documents remain authoritative for field and behavior details.

## Phase 1: Setup

**Purpose** — Pin reproducible tooling and establish the local same-origin test path.

- [X] T001 Pin stable Rust and Node 26 LTS in `rust-toolchain.toml` and `.node-version`, and add build and test excludes in `.gitignore`.
- [X] T002 [P] Initialize Axum, Tokio, Serde, and test dependencies in `backend/Cargo.toml`, `backend/Cargo.lock`, and `backend/src/main.rs`.
- [X] T003 [P] Initialize React, Vite, TypeScript, assistant-ui, and frontend test tooling in `frontend/package.json`, `frontend/package-lock.json`, `frontend/vite.config.ts`, and `frontend/src/main.tsx`.
- [X] T004 [P] Configure Playwright Chromium and iPhone-sized WebKit, failing-test traces, and a built frontend served by the local Rust app in `e2e/package.json`, `e2e/package-lock.json`, and `e2e/playwright.config.ts`.

## Phase 2: Foundation

**Purpose** — Prove literal browser QUERY and establish the shared fixture and typed boundaries.

- [X] T005 [P] Add method and JSON-body assertions against the actual browser request in `e2e/query-method.spec.ts`. Cover Chromium and WebKit, the Rust response, and POST returning 405 with `Allow: QUERY`.
- [X] T006 [P] Use the `stations` and `trips` generator in the reviewed wireframe at `~/.codex/visualizations/2026/12/04/01a23fe1-c7c1-7220-970a-71cee055b123/bike-share-reviewed-design.html` as the fixture source. Preserve the generator and station data in `fixtures/generate-bike-share.mjs` and commit its output in `fixtures/bike-share-v1.json`. Verify the fixture counts, sorted page anchor, and trip details in SC-001 through SC-004, then freeze the fixture version. Subsequent builds use the checked-in fixture and generator. Implement the [data model](data-model.md) fields `Trip.id`, `Trip.serviceDate`, `Trip.originStationId`, `Trip.destinationStationId`, `Trip.bikeType`, `Trip.departureTime`, `Trip.arrivalTime`, `Trip.durationMinutes`, `Trip.distanceKm`, `Station.id`, `Station.name`, and `Station.downtown`.
- [X] T007 Serve compiled frontend assets and API routes from one Axum origin in `backend/src/router.rs`. Add a temporary QUERY method/body probe, path-scoped method enforcement, and bounded request sizes and timeouts. Pass T005 against Axum directly before building the dashboard. If a Vite proxy is introduced, verify the same behavior there.
- [X] T008 [P] Define strict request and result types in `backend/src/domain.rs` and `backend/src/error.rs` against OpenAPI, including absent-versus-null filter patch behavior and safe public errors. Implement the [data model](data-model.md) fields `FilterSet.dateFrom`, `FilterSet.dateTo`, `FilterSet.text`, `FilterSet.station`, `FilterSet.dayType`, `FilterSet.bikeType`, `FilterSet.minDurationMinutes`, `DashboardQuery.templateId`, `DashboardQuery.filters`, `DashboardQuery.sort`, and `DashboardQuery.page`.
- [X] T009 [P] Add the typed browser client in `frontend/src/api/client.ts` and `frontend/src/api/contracts.ts`. Use relative URLs, preserve literal QUERY, and expose consistent errors for invalid input and unavailable dependencies.
- [X] T010 Load and validate the versioned trip fixture, declare the repository interface for local and hosted storage, and wire readiness to the configured source and dataset in `backend/src/trips/mod.rs`, `backend/src/trips/fixture.rs`, and `backend/src/routes/health.rs`.
- [X] T011 Record the local browser method evidence and reproducible command in `specs/001-chat-dashboard/evidence/local-query.md`. An incompatible browser path blocks the local milestone.

## Phase 3: User Story 1 — Attach a dashboard to a chat (P1)

**Goal** — A blank chat can attach the bike-share preset from the Dashboards side picker.

**Independent test** — Open and dismiss the picker in a blank chat, then attach **Bike-share trips**. Verify the four summary cards, five charts, 996 total trips, and eight first-page rows. Reselect the preset and verify the same instance is retained.

- [X] T012 [P] [US1] Add live-router QUERY contract tests in `backend/tests/dashboard_contract.rs`. Check OpenAPI payloads, default results, status and cache headers, malformed JSON, unsupported content type and method, and unavailable data.
- [X] T013 [P] [US1] Add the blank-chat, picker dismissal, attachment, and repeat-selection browser tests in `e2e/attach-dashboard.spec.ts`.
- [X] T014 [P] [US1] Implement matching, stable fixture/duration ordering, active-window aggregation, and bounded paging in `backend/src/dashboard/query.rs` and `backend/src/dashboard/aggregate.rs`. Implement the [data model](data-model.md) fields `DashboardQuery.filters`, `DashboardQuery.sort`, `DashboardQuery.page`, `DashboardResult.matchingTrips`, `DashboardResult.averageDurationMinutes`, `DashboardResult.activeStations`, `DashboardResult.weekendShare`, `DashboardResult.charts`, and `DashboardResult.table`.
- [X] T015 [P] [US1] Define the preset catalog and session state in `frontend/src/dashboard/templates.ts` and `frontend/src/chat/session.ts`. Implement the [data model](data-model.md) fields `DashboardTemplate.id`, `DashboardTemplate.title`, `DashboardTemplate.widgets`, `DashboardTemplate.filterTypes`, `DashboardTemplate.stations`, `DashboardTemplate.startingView`, `DashboardView.templateId`, `DashboardView.query`, `DashboardView.trendMode`, `DashboardView.selectedTripId`, and `DashboardView.layout`.
- [X] T016 [US1] Replace the QUERY probe with the real read-only route in `backend/src/routes/dashboard.rs` and `backend/src/router.rs`. Pass T005 against the real result and T012 against the fixture repository.
- [X] T017 [US1] Build the blank composer, assistant-ui ExternalStoreRuntime adapter, Dashboards side picker, and per-chat attachment in `frontend/src/chat/Workspace.tsx`, `frontend/src/chat/AssistantRuntime.tsx`, and `frontend/src/dashboard/DashboardPicker.tsx`.
- [X] T018 [US1] Load the starting view and render the summary cards, five labeled charts, and first table page in `frontend/src/dashboard/DashboardPanel.tsx`, `frontend/src/dashboard/Charts.tsx`, and `frontend/src/dashboard/TripTable.tsx`. Pass the independent browser test.

## Phase 4: User Story 2 — Explore trips through chat and direct controls (P1)

**Goal** — An editable suggestion or manual controls apply equivalent changes to the same dashboard.

**Independent test** — Return 62 June downtown weekend trips by chat and by hand. Sort duration descending and go to page two to see #698 first. Remove Weekends for 186 trips and page one. Check June 1–14 plus Central gives 26, and an ambiguous request preserves the last view.

- [X] T019 [P] [US2] Add Rust unit and live-router tests in `backend/src/dashboard/query_tests.rs` and `backend/tests/interpret_contract.rs`. Cover filter boundaries, case-insensitive text, empty data, stable ties, ordered actions, relative page, clarification, unsupported and unattached prompts, and invalid envelopes.
- [X] T020 [P] [US2] Add browser and reducer tests in `e2e/explore-dashboard.spec.ts` and `frontend/src/dashboard/actions.test.ts`. Check result parity, contextual draft-only pills, chips and clear-all, both duration sorts, page controls, line/bar, unchanged summaries when paging, and preservation/retry after errors.
- [X] T021 [P] [US2] Implement deterministic stub interpretation, strict ordered action validation, and the provider boundary in `backend/src/assistant/mod.rs`, `backend/src/assistant/actions.rs`, and `backend/src/assistant/stub.rs`. Implement the [data model](data-model.md) fields `AssistantInterpretation.outcome`, `AssistantInterpretation.actions`, and `AssistantInterpretation.message`.
- [X] T022 [P] [US2] Build the shared tentative-action reducer and transactional read/commit controller in `frontend/src/dashboard/actions.ts` and `frontend/src/chat/interactions.ts`. Keep the last committed data visible, validate current revision, support explicit retry, and emit one eligible commit notice. Implement the [data model](data-model.md) fields `DashboardView.query`, `DashboardView.trendMode`, `DashboardView.selectedTripId`, `DashboardView.snapshot`, `Interaction.id`, `Interaction.chatId`, `Interaction.source`, `Interaction.baseRevision`, `Interaction.fromSuggestion`, and `Interaction.submittedRequest`.
- [X] T023 [US2] Wire the bounded interpretation endpoint in `backend/src/routes/interpret.rs` and `backend/src/router.rs`. Return proposals or feedback only and pass the OpenAPI and no-change tests in T019.
- [X] T024 [P] [US2] Wire shared filters, removable chips, clear-all, duration sort, numbered and previous/next paging, and line/bar controls through T022 in `frontend/src/dashboard/Filters.tsx`, `frontend/src/dashboard/TripTable.tsx`, and `frontend/src/dashboard/DashboardPanel.tsx`. Keep filters accessible in empty and recoverable failure states.
- [X] T025 [P] [US2] Wire starter and applicable follow-up pills, draft editing, Send, interpreted responses, applied-action confirmations, and clarification/unsupported feedback in `frontend/src/chat/Composer.tsx`, `frontend/src/chat/Suggestions.tsx`, and `frontend/src/chat/AssistantRuntime.tsx`. Keep suggestion attribution through edits and retry. Pass T020 with T024.

## Phase 5: User Story 3 — Inspect a trip (P2)

**Goal** — The table and assistant open the same trip detail view.

**Independent test** — Open #984 from the table and the contextual suggestion. Confirm the 70-minute classic ride from Market to Union, close the drawer, and verify filters, sort, page, and focus. Verify an unknown ID preserves the view.

- [X] T026 [P] [US3] Test GET detail and OpenAPI payloads for known and unknown IDs and a trip outside the active filter in `backend/tests/trips_contract.rs`.
- [X] T027 [P] [US3] Test row versus prompt parity, focus return and fallback, zero-row suggestion eligibility, out-of-filter lookup, and no partial commit when a detail read fails in `e2e/trip-details.spec.ts`.
- [X] T028 [P] [US3] Wire the repository-backed trip route in `backend/src/routes/trips.rs`, including 404 for a missing trip, and register it in `backend/src/router.rs` after T023. Return origin and destination labels, service date, both times, bike type, duration, and distance.
- [X] T029 [US3] Add the shared detail read and commit flow, the contextual open-trip pill, row action, and wide drawer/narrow screen in `frontend/src/chat/interactions.ts`, `frontend/src/chat/Suggestions.tsx`, `frontend/src/dashboard/TripTable.tsx`, and `frontend/src/dashboard/TripDetails.tsx`. Focus the heading when opening in the active chat, restore focus to the opener or table heading on close, and pass T026–T027.

## Phase 6: User Story 4 — Move between chats and layouts (P2)

**Goal** — Each chat restores its own workspace across view changes and same-tab reload.

**Independent test** — Change Chat A, start Chat B while A is pending, and confirm B stays untouched. Return to A, expand chat and dashboard, then reload with an unsent suggestion and open details. Verify restoration and that interrupted work is retryable.

- [X] T030 [P] [US4] Test chat switching, stale revisions, interrupted and completed reloads, late responses, and focus isolation in `frontend/src/chat/session.test.ts` and `e2e/chat-isolation.spec.ts`.
- [X] T031 [P] [US4] Add Chromium and WebKit layout and accessibility flows in `e2e/responsive-workspace.spec.ts`. Cover split, full-width chat/dashboard, narrow back navigation, keyboard traversal and focus, and representative 14-inch, 16-inch, and desktop window sizes.
- [X] T032 [US4] Persist and hydrate state per chat in `frontend/src/chat/session.ts` and `frontend/src/chat/sessionStorage.ts`. Keep the active chat separate and allow retry of interrupted work with its original attribution. Implement the [data model](data-model.md) fields `ChatSession.id`, `ChatSession.transcript`, `ChatSession.draft`, `ChatSession.fromSuggestion`, `ChatSession.pendingInteractionId`, `ChatSession.dashboardRevision`, and `DashboardView.layout`.
- [X] T033 [US4] Bind chat navigation and the split, expanded and narrow layouts to the session state in `frontend/src/chat/Workspace.tsx`, `frontend/src/chat/ChatList.tsx`, and `frontend/src/workspace.css`. Keep late updates scoped to their origin and pass T030–T031.

## Phase 7: Cross-cutting delivery and pilot acceptance

### Local demo and adoption

- [X] T034 [P] Add telemetry API and UI tests in `backend/tests/adoption_contract.rs`, `frontend/src/analytics/adoption.test.ts`, and `e2e/adoption.spec.ts`. Cover source parity, suggestion attribution, compound actions, excluded events, failure followed by the first successful retry under the same ID and source, duplicate delivery, conflicting reuse, report denominators, and queues resuming after reconnect or reload.
- [X] T035 [P] Add credential-free PR verification in `.github/workflows/verify.yml` for Rust and TypeScript unit tests, live API and OpenAPI contract integration, Chromium and WebKit Playwright, and browser accessibility results. Validate the OpenAPI 3.2 QUERY key and save failing traces.
- [X] T036 [P] Implement the in-memory, create-only adoption sink and metadata-only event route in `backend/src/analytics/mod.rs`, `backend/src/analytics/memory.rs`, and `backend/src/routes/adoption.rs`. Register the handler in `backend/src/router.rs`. Implement the [data model](data-model.md) fields `AdoptionEvent.sessionId`, `AdoptionEvent.interactionId`, `AdoptionEvent.occurredAt`, `AdoptionEvent.templateId`, `AdoptionEvent.source`, `AdoptionEvent.actionKinds`, and `AdoptionEvent.fromSuggestion`.
- [X] T037 [P] Connect the commit notice to a bounded tab-scoped delivery queue in `frontend/src/analytics/adoption.ts` and `frontend/src/chat/interactions.ts`. Keep one event and stable identity per eligible interaction, preserve committed UI on delivery failure, and exclude raw prompts and filter values.
- [X] T038 Add a local-only report route and a command to query it in `backend/src/analytics/report.rs`, `backend/src/router.rs` and `specs/001-chat-dashboard/quickstart.md`. Report UI and chat interactions by action type and both chat shares for the selected window from the running local process, exercise identical-event replay, and pass T034. Keep the local report route disabled in hosted mode.
- [X] T039 Run the stub quickstart and save verified flows, test results, and rendered layout evidence in `specs/001-chat-dashboard/evidence/local-demo.md`. Include physical iPhone Safari typing and Send with the keyboard open and the 14-inch, 16-inch, and desktop window checks. Record any unavailable device as an unverified acceptance check.

### Model evaluation

- [X] T040 [P] Author and freeze 25–40 labeled synthetic cases in `fixtures/evals/v0.1.json`. Tag the core demo, ambiguity and invalid requests as critical. Implement the [data model](data-model.md) fields `EvalCase.id`, `EvalCase.prompt`, `EvalCase.dashboard`, `EvalCase.expected`, and `EvalCase.critical`.
- [X] T041 [P] Add the deterministic scorer and runner tests in `backend/src/bin/eval.rs`, `backend/src/eval/mod.rs`, and `backend/tests/eval_scorer.rs`. Compare ordered outcomes, grade invalid/unintended actions, errors, and timeouts, and summarize warm and cold timing and usage. Implement the [data model](data-model.md) fields `EvalRun.runnerVersion`, `EvalRun.fixtureVersion`, `EvalRun.provider`, `EvalRun.deployment`, `EvalRun.timingContext`, `EvalRun.caseResults`, `EvalRun.unintendedOperations`, `EvalRun.usageEstimate`, and `EvalRun.aggregateScores`.
- [X] T042 [P] Integrate Microsoft-Decision-1.1 in `backend/src/assistant/decision.rs`. Use Entra authentication and bounded typed choices, resolving exact arguments and action order against the shared contract. Cover unclear arguments and provider errors using local adapter tests.
- [X] T043 [P] Integrate an available compact Foundry structured-output baseline in `backend/src/assistant/structured.rs`. Feed strict outputs through the same validator and run local adapter tests.
- [X] T044 Wire provider configuration and authenticated on-demand live evals in `backend/src/assistant/mod.rs` and `.github/workflows/model-eval.yml`. Add credential-free stub scores to `.github/workflows/verify.yml`. Document the pre-pilot setup in `specs/001-chat-dashboard/quickstart.md`. Check region, access, quota, data handling and estimated spend before provisioning eval resources or making live calls. Grant the eval workflow's dedicated federated managed identity inference access only. Give the owner's Entra identity scoped inference access for the local browser run and use a loopback-only app with the real adapter and synthetic fixture. Save results without credentials or real user data.
- [X] T045 Run frozen cases and compare both candidates in `specs/001-chat-dashboard/evidence/model-eval.md`. Record unavailable candidates with reasons, correctness and all critical cases, token costs, warm and cold timing, and pre-pilot Send-to-commit measurements for each available candidate using the same fixture, network and browser protocol. Record the warm-up, sample count, p50 and p95, a separate cold run, and model, data-fetch and rendering timings. Keep reruns separate. Select one model for pilot only after the documented correctness, timing, and budget gates are met and the result is reviewed.

### Azure pilot

- [X] T046 [P] Verify current region, quota, Cosmos free-tier eligibility, and modeled total costs before provisioning in `specs/001-chat-dashboard/evidence/pilot-cost.md`. Use the plan's owner, chat, and eval assumptions and measured usage when available. Record the US$10/month gate and Actual cost review steps.
- [X] T047 [P] Add local Cosmos adapter contract and repository parity tests in `backend/tests/cosmos_repository.rs`. Cover query parameters, all supported filters and sorts, stable ties, hosted trip details, create-only adoption conflicts, and queries on non-key properties.
- [X] T048 [P] Add the single release image and build check in `Dockerfile` and `.dockerignore`. Include the compiled React assets in the Rust-serving image and pin the deployed image by digest.
- [X] T049 [P] Implement hosted trip and adoption storage in `backend/src/trips/cosmos.rs` and `backend/src/analytics/cosmos.rs`. Use runtime managed identity, parameterized trip filters, ordered projections and shared aggregation, persistent trip details, and create-only deduplication. Retain pilot events with no TTL. Implement the [data model](data-model.md) storage fields `HostedTripDocument.datasetId`, `HostedTripDocument.id`, `HostedTripDocument.tripId`, `HostedTripDocument.originStationName`, `HostedTripDocument.destinationStationName`, `HostedTripDocument.originDowntown`, `HostedTripDocument.searchLabels`, `HostedAdoptionDocument.pilotId`, and `HostedAdoptionDocument.id`.
- [X] T050 [P] Implement owner-only authorization and the dashboard-route-only smoke role in `backend/src/auth.rs` and `backend/tests/auth.rs`. Verify owner tenant and immutable ID, reject anonymous and other signed-in callers, and limit the health exception to minimal readiness.
- [ ] T051 [P] Define the pilot resources in `infra/main.bicep`, `infra/cosmos.bicep`, and `infra/identities.bicep`. Configure Container Apps Consumption (zero min, one max), Entra app access, registry pull, model access, indexed trip/adoption containers and duration indexes, and scoped runtime, pull, deploy/seed, smoke, and owner report access per the plan. Disable local/key authentication where supported.
- [ ] T052 [P] Implement versioned seed and read-only operational reporting commands in `infra/seed-trips.sh` and `infra/report-adoption.sh`. Check fixture IDs, count, and integrity; accept identical seed reruns and fail on conflicts. Report by source, kind, date and suggestion attribution through scoped Entra access. Include chat interaction share and active-session chat share for the chosen window as defined in the data model.
- [ ] T053 Wire the production storage, owner access, and selected provider in `backend/src/main.rs` and `backend/src/router.rs`. Add OIDC bootstrap instructions and a main-only manual release workflow in `infra/README.md`, `infra/smoke.sh`, and `.github/workflows/deploy-pilot.yml`. Provision through Bicep, seed and verify before promotion, test the candidate revision with its read-only smoke identity, record owner-run latency evidence before promoting, and roll back traffic on post-promotion failure. Keep the prior dataset and adoption events, and leave an unsuccessful first release unpublished.
- [ ] T054 After T039, T045, and T046, run the Azure workflow and record evidence in `specs/001-chat-dashboard/evidence/azure-pilot.md`. Verify real browser traffic and negotiated HTTP/1.1 and HTTP/2 QUERY, readiness, owner/denial/smoke cases, managed identity role limits, all supported Cosmos filtering and paging, queryable persisted properties, and dashboard read latency. Repeat the warm and cold Send-to-commit measurement as the owner on the candidate revision with hosted Cosmos DB before promotion. Verify redeploy preserves 996 trips and deduplicated adoption. Exercise pre- and post-promotion failures, check Actual cost, and update `specs/001-chat-dashboard/quickstart.md` with verified commands.

## Dependencies and execution order

- **Setup → Foundation → US1 → US2 → US3 → US4 → local demo checkpoint.** US2 uses US1's attachment and query. US3 extends US2's shared commit path, and US4 verifies persistence and isolation of the complete workspace.
- **Local demo → model evaluation → Azure pilot release.** The live eval may need separately authorized Foundry access. The deployed pilot stays gated on a passing candidate, total cost estimate, and working ingress QUERY. Local work never requires Azure access.
- T002–T004 can proceed together after T001. Run T005 against the probe after T007 and against the real dashboard after T016. T005–T006 can be authored together, as can T008–T009.
- Start each story by writing its tests. Tests that exercise a new behavior should fail until the relevant implementation lands. For US1 work on T012–T013 together, then on T014–T015 together. For US2 work on T019–T020 together, then T021–T022. Pair T024 with T025 after T022 and the interpretation contract are ready. For US3 author T026–T027 alongside the isolated trip handler portion of T028, then wire T029. For US4 author T030–T031 together before persistence and layout integration.
- In the local release checks, T034–T037 can proceed together after the story work. T038 depends on the sink and client queue. T039 depends on the completed local checks.
- Author T040–T043 in parallel. T041 can be built with small in-test scoring cases while the release suite is drafted. T044 prepares Foundry access and the loopback browser path before T045 runs the frozen comparison. Confirm the pre-pilot estimate before any eval provisioning and review the complete pilot estimate in T046 before provisioning pilot resources. After the local checkpoint, prepare Azure tests, cost review, adapters, image, access, and infrastructure in parallel where files do not overlap. Build the release workflow after its resource definitions and commands are ready. T054 waits for all release gates and the workflow.

## Requirements coverage

| Scope | Implementation and evidence |
| --- | --- |
| FR-001–FR-002, SC-001 | T012–T018 |
| FR-003–FR-006, SC-002–SC-003, SC-006 | T019–T025, T027 |
| FR-007, SC-004 | T026–T029 |
| FR-008–FR-009, SC-005 | T030–T033, T039 |
| FR-010, SC-007 | T034, T036–T039, T049, T052, T054 |
| FR-011, SC-009 | T050–T054 |
| SC-008, SC-011 | T040–T045, T054 |
| SC-010 | T046, T054 |

## Implementation strategy

1. **First vertical slice (US1)** — Start a blank chat, select **Bike-share trips**, and verify the full default dashboard loads over real browser QUERY using the local fixture.
2. **First implementation milestone (US1–US4 and T034–T039)** — Finish the local, browser-verifiable assistant demo with the stub, including adoption parity, trip details and chat isolation. Use the quickstart as the demo script.
3. **Model and hosted milestones (T040–T054)** — Compare candidates on frozen cases, then release one qualifying configuration through GitHub Actions and verify persistence, access, ingress and cost.
