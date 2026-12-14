# Fleet maintenance implementation tasks

**Inputs** [Spec](spec.md), [plan](plan.md), [research](research.md), [data model](data-model.md), [API contract](contracts/dashboard.md), and [verification guide](quickstart.md).

Write the listed tests before their feature code. `[P]` identifies work that can run alongside another task in the same phase once its stated dependencies are ready. Paths starting at the repository root identify existing files or planned file locations.

## Phase 1. Setup

- [ ] T001 [P] Record the existing Bike-share API, browser, and assistant regression commands and their baseline outcomes in `specs/011-fleet-maintenance/quickstart.md` before changing shared code.
- [ ] T002 [P] Define a fixed clock, two fictional shops, restricted and broader viewer scenarios, and independently calculated expected statuses, counts, and job orders in `fixtures/fleet-maintenance-expected.json`. Include at least 100 matching Morgan jobs outside the unfiltered first page.
- [ ] T003 [P] Set up the synthetic case schema, environment, dependency lock, and scorer entry-point structure in `e2e/maintenance-eval/pyproject.toml` and `e2e/maintenance-eval/README.md` using the MLflow decisions in [research.md](research.md#evaluation-and-telemetry).

## Phase 2. Foundations

- [ ] T004 [P] Write fixture validation and access tests for duplicate IDs, inconsistent labels, dependency cycles, cross-shop membership, restricted jobs within a shop, and spoofed viewer identity in `backend-dotnet-tests/MaintenanceFixtureChecks.cs`.
- [ ] T005 [P] Write browser unit tests for template-scoped state, persistence without raw Fleet text, switching conversations, and stale response rejection in `frontend/src/chat/fleetState.test.ts`.
- [ ] T006 [P] Write fixture-backed HTTP contract tests for the Fleet request discriminator, unchanged Bike responses, literal QUERY, authorization, and malformed payload rejection in `e2e/port/maintenance-api.spec.ts`. Include the file in `e2e/port.config.ts`.
- [ ] T007 Create the deterministic synthetic data in `fixtures/fleet-maintenance-v1.json` and its generator in `fixtures/generate-fleet-maintenance.mjs` with expected scenarios from T002. Use [data-model.md](data-model.md#persistent-records) for `Shop.id`, `Shop.displayName`, `Shop.timeZone`, `Person.id`, `Person.displayName`, and `Person.teamLabel`.
- [ ] T008 Define and validate the record types and fixture graph in `backend-dotnet/Features/Maintenance/MaintenanceRecords.cs` and `backend-dotnet/Features/Maintenance/MaintenanceFixture.cs`. Apply [data-model.md](data-model.md#persistent-records) to `ServiceJob.shopId`, `ServiceJob.id`, `ServiceJob.bikeId`, `ServiceJob.title`, `ServiceJob.ownerId`, `ServiceJob.dueDate`, `ServiceJob.completionState`, `ServiceJob.checklistSteps`, `ServiceJob.partsOrders`, `ChecklistStep.id`, `ChecklistStep.title`, `ChecklistStep.assigneeId`, `ChecklistStep.dueDate`, `ChecklistStep.workState`, `ChecklistStep.required`, `ChecklistStep.prerequisiteIds`, `PartsOrder.id`, `PartsOrder.title`, `PartsOrder.assigneeId`, `PartsOrder.supplier`, `PartsOrder.dueDate`, `PartsOrder.orderState`, `PartsOrder.required`, and `PartsOrder.priority`. Follow the validation rules in [Derived values](data-model.md#derived-values).
- [ ] T009 Resolve the Fleet viewer from authenticated identity in `backend-dotnet/Features/Maintenance/MaintenanceAccess.cs` and register the fixture path, clock, and runtime checks in `backend-dotnet/Program.cs` and `backend-dotnet-tests/Program.cs`. Apply [data-model.md](data-model.md#persistent-records) to `ViewerProfile.personId`, `ViewerProfile.allowedShopIds`, and `ViewerProfile.visibleJobIdsByShop`. Enforce scope before projecting results and limit injected viewer identities to local tests.
- [ ] T010 Add the Fleet template discriminators and preserve existing request shapes in `backend-dotnet/Features/Dashboard/Query/QueryDashboardEndpoint.cs` and `backend-dotnet/Features/Assistant/Interpret/InterpretRequest.cs`.
- [ ] T011 Add a Fleet state variant using the existing chat revision guard in `frontend/src/chat/fleetState.ts`, `frontend/src/chat/Workspace.tsx`, and `frontend/src/chat/sessionStorage.ts`. Test that attaching Fleet removes previously persisted chat text and that restoration revalidates the authorized shop before displaying data.

## Phase 3. US1 · See what needs attention (P1)

**Independent check** Attach Fleet as Alex. Match both queues and cards to the authorized fixture. Switch to Bike-share in a separate chat and back.

- [ ] T012 [P] [US1] Write exact status and priority cases in `backend-dotnet-tests/MaintenanceStatusChecks.cs` for shop-local midnight, missing dates, risk, blocked overdue, completion, an actionable child on another person's job, and stable deadline-first ties.
- [ ] T013 [P] [US1] Write the dashboard baseline and two-template isolation browser flow in `e2e/port/maintenance-workspace.spec.ts`, and register that file in `e2e/port.config.ts` after T006.
- [ ] T014 [US1] Implement status derivation and actionable ranking in `backend-dotnet/Features/Maintenance/MaintenanceStatus.cs` from [data-model.md](data-model.md#derived-values). Use the shop-local clock. Keep the overdue badge separate and select one leading action per personal job.
- [ ] T015 [US1] Return disjoint cards, the first five eligible personal job rows, and the full authorized queue count with initial pagination in `backend-dotnet/Features/Maintenance/MaintenanceQuery.cs` and `backend-dotnet/Features/Maintenance/MaintenanceQueryEndpoint.cs`.
- [ ] T016 [US1] Register Fleet in `frontend/src/dashboard/templates.ts` and `frontend/src/dashboard/DashboardPicker.tsx`. Render scoped cards, the two queues, and an empty personal queue in `frontend/src/dashboard/MaintenanceDashboard.tsx`.
- [ ] T017 [US1] Verify the fixture endpoint and browser scenario against the independent expectations in `e2e/port/maintenance-api.spec.ts` and `e2e/port/maintenance-workspace.spec.ts`.

## Phase 4. US2 · Filter and sort through chat or UI (P1)

**Independent check** From a fixture-backed Fleet view, find someone missing from page one, apply exact and group assignee filters, then compare the rows, totals, and ordered results from chat and UI.

- [ ] T018 [P] [US2] Write deterministic coverage for every field's allowed operators and both sort directions, missing values, tied keys, same-child predicates, deduplication, page reset, and empty results in `backend-dotnet-tests/MaintenanceQueryChecks.cs`.
- [ ] T019 [P] [US2] Write resolver tests for exact and partial names, duplicate names, separate prefix and contains ID sets, missing names, complete groups across option pages, restricted jobs, and stale access in `backend-dotnet-tests/MaintenanceAssigneeChecks.cs`.
- [ ] T020 [P] [US2] Add HTTP contract cases for scoped options, single IDs, explicit name groups, and out-of-scope or incomplete results in `e2e/port/maintenance-api.spec.ts`. Include a real count and first-page assertion for the 100 matching Morgan fixture.
- [ ] T021 [P] [US2] Write UI coverage for keyboard picker browsing, off-page names, group selection, parity with chat, and a failed lookup preserving the view in `e2e/port/maintenance-filters.spec.ts`.
- [ ] T022 [US2] Add the field and operator registry and the query pipeline in `backend-dotnet/Features/Maintenance/MaintenanceFields.cs` and `backend-dotnet/Features/Maintenance/MaintenanceQuery.cs`. Apply access and filters before counts, sorting, and paging. Preserve unrelated filters and distinguish headline and deadline filters.
- [ ] T023 [US2] Build the distinct authorized assignee set and matching rules in `backend-dotnet/Features/Maintenance/MaintenanceAssignees.cs`. Scope by shop and selected assignment type, then resolve all matches server-side. Keep results independent of the current rows, page, and unrelated filters.
- [ ] T024 [US2] Implement `QUERY /api/dashboard/assignees` in `backend-dotnet/Features/Maintenance/MaintenanceAssigneesEndpoint.cs` and canonical ID and group handling in `backend-dotnet/Features/Maintenance/MaintenanceQueryEndpoint.cs`. Bind options to current access and preserve the view on ambiguity, no match, or incomplete results.
- [ ] T025 [US2] Wire UI filters, sort, and the searchable, paginated assignee picker to the same operations in `frontend/src/dashboard/MaintenanceFilters.tsx`, `frontend/src/dashboard/MaintenanceAssigneePicker.tsx`, and `frontend/src/api/client.ts`. Include a deliberate apply-all group control and display the committed count.
- [ ] T026 [US2] Add deterministic Fleet filter, sort, and page proposals and typed validation in `backend-dotnet/Features/Maintenance/MaintenanceInterpretation.cs` and connect to the existing interpreter dispatch. Treat the name and mode as typed arguments and keep resolved IDs behind the API.
- [ ] T027 [US2] Apply Fleet view changes through the workspace success-only commit path in `frontend/src/chat/interactions.ts`. Verify revisions during lookup, clarification, and dashboard sync, then register and run the filter browser suite from `e2e/port.config.ts`.

## Phase 5. US3 · Understand why a job is blocked (P1)

**Independent check** Open a known fixture job by job ID from the authorized queue. See which child is blocking the job, who owns it, and what date matters. Close it and confirm the queue stays in place.

- [ ] T028 [P] [US3] Add HTTP detail tests for expected child records, missing and inaccessible IDs, hidden labels, and protected direct requests in `e2e/port/maintenance-details-api.spec.ts`.
- [ ] T029 [P] [US3] Write slideout tests for keyboard opening, focus return, blocked and overdue reasons, mobile layout, closing, and preserving filters and sort in `e2e/port/maintenance-details.spec.ts`. Cover the filter-sort-open sequence, a failed detail after a successful queue update, and an ambiguous filter that preserves the whole previous view.
- [ ] T030 [US3] Implement authorized detail retrieval and the dependency explanation in `backend-dotnet/Features/Maintenance/MaintenanceDetailsEndpoint.cs`. Project child fields and labels according to [data-model.md](data-model.md#persistent-records). Return the same missing result for unknown and inaccessible IDs.
- [ ] T031 [US3] Build the accessible slideout and navigate to it from both queues using `frontend/src/dashboard/MaintenanceDetails.tsx` and `frontend/src/dashboard/MaintenanceDashboard.tsx`. Keep the active view and original opener so closing restores focus.
- [ ] T032 [US3] Add chat lookup and open proposals for safe job references in `backend-dotnet/Features/Maintenance/MaintenanceInterpretation.cs`. In `frontend/src/chat/interactions.ts`, open a combined request's job from the newly committed queue and preserve that queue on a detail failure. Authorize and check revisions at each step. Register the two detail suites in `e2e/port.config.ts`.

## Phase 6. US4 · Ask what to work on next (P2)

**Independent check** Ask for priorities in an existing filtered view. Compare the answer and ordered job IDs, then ask to open the first job. The explicit open affects only the detail selection.

- [ ] T033 [P] [US4] Draft at least 12 independent synthetic conversations with separate tuning and holdout sets in `e2e/maintenance-eval/cases.jsonl`. Include scope, deadlines, corrections, status transitions, explicit name groups, rejected actions, and cases where the dashboard must stay as it was.
- [ ] T034 [P] [US4] Write C# provider-output and stub checks for Waiting on me, read-only scope, ranked references, missing context, disallowed actions, and incomplete SSE in `backend-dotnet-tests/MaintenanceAssistantChecks.cs`.
- [ ] T035 [P] [US4] Write conversation and revision browser coverage in `e2e/port/maintenance-chat.spec.ts` for editable suggestions, no-op queries, slow sync, ambiguous names after a shop switch, and a follow-up to open a previous result.
- [ ] T036 [US4] Add Fleet intent definitions and the model prompt catalog in `backend-dotnet/Features/Maintenance/MaintenanceIntentContract.cs`. Provide only supported fields and operations and scoped reference context. Use the existing provider transport and one model call.
- [ ] T037 [US4] Run read-only priority and blocker answers and resolve explicit follow-up references in `backend-dotnet/Features/Maintenance/MaintenanceInterpretation.cs`. Revalidate any stored references against current shop access and state. Emit typed UI edits only when requested.
- [ ] T038 [US4] Add the editable Waiting on me prompt in `frontend/src/chat/Suggestions.tsx`, preserve Fleet history only within the active session, and register `e2e/port/maintenance-chat.spec.ts` in `e2e/port.config.ts`.

## Phase 7. Telemetry, cloud data, and release verification

- [ ] T039 [P] Write adoption and runtime privacy tests in `frontend/src/analytics/adoption.test.ts` and `backend-dotnet-tests/MaintenanceTelemetryChecks.cs`. Check exact operation fields, source, retry deduplication, and that prompts, raw names and IDs, search terms, and marker text stay out of collection. Include failed and no-op changes and a committed queue change followed by a failed detail fetch.
- [ ] T040 Extend the approved success-only event shape and validation in `frontend/src/analytics/adoption.ts` and `backend-dotnet/Features/Analytics/RecordInteraction/AdoptionEvent.cs`. Preserve support for older Bike events and confirm request bodies are excluded from operational logs.
- [ ] T041 [P] Write continuation, exact results, and cross-shop authorization checks for the pilot data adapter in `backend-dotnet-tests/MaintenanceCosmosChecks.cs`, including empty and incomplete reads.
- [ ] T042 Add the maintenance container and read/seed identity permissions in `infra/cosmos.bicep`. Seed and verify the fictional shop partitions idempotently and keep the existing Bike fixture proof in `infra/release.sh` and `.github/workflows/deploy-pilot.yml`.
- [ ] T043 Add the bounded Cosmos reader in `backend-dotnet/Features/Maintenance/MaintenanceCosmos.cs`, register it in `backend-dotnet/Program.cs`, and exercise the same domain functions with the local fixture and cloud data. Walk all pages without accepting incomplete reads.
- [ ] T044 [P] Implement the provider-neutral MLflow HTTP runner and independent assertions in `e2e/maintenance-eval/run.py` and `e2e/maintenance-eval/scorers.py`. Compare exact actions, scopes, returned IDs, and final state. Keep the holdout separate, repeat critical live cases within the request cap, and upload synthetic results only.
- [ ] T045 Extend `.github/workflows/verify.yml` with deterministic tests and the synthetic MLflow stub run and use `.github/workflows/model-eval.yml` or its dedicated Fleet companion for budgeted live replay. Keep the existing Bike and Azure deployment gates.
- [ ] T046 Run the deterministic PR checks, then run the owner smoke and live replay after direct deployment using `specs/011-fleet-maintenance/quickstart.md`. Record Chromium and iPhone-size WebKit evidence, available physical Safari evidence, HTTP/2 QUERY, cross-shop denial, critical eval results and failures, privacy checks, and latencies with Cosmos units in `specs/011-fleet-maintenance/evidence.md`.
- [ ] T047 Refresh the portable options, prompt, and eval examples in `specs/010-model-first-inference/work-handoff.md` using the verified fixture and results. Keep work data and proprietary identifiers outside the public repository.

## Dependencies and parallel work

Setup feeds foundations. Each story can use a seeded, authorized fixture, and its independent check targets that story's added behavior. US1 needs the foundation. US2 and US3 use the US1 shell and can proceed in parallel until they touch shared workspace wiring or test registration. US4 uses the previous stories' typed operations and the detail route. Keep edits to `Workspace.tsx`, `MaintenanceInterpretation.cs`, and `e2e/port.config.ts` sequential.

- US1 status gold cases and the initial browser scenario can be prepared independently.
- US2 query-unit cases, assignee resolver cases, HTTP contract cases, and browser cases can be written in separate files before their features.
- US3 API cases and browser focus/navigation cases can be written together by different reviewers.
- US4 blind case authors and browser coverage can work from the written behavior while provider-output tests are prepared.
- Telemetry tests, Cosmos reader tests, and MLflow scorers can proceed in separate files. Keep cloud release, combined CI, and evidence collection sequential.

## Implementation strategy

Start with US1 as the first independently demonstrable milestone. Then deliver the assignee lookup and exact filters/sorting, followed by the detail slideout and follow-up chat behavior. Keep deterministic tests and the Bike regression suite green as each slice lands. Run the cloud and live-model gates after the local demo works. Track completion against the [plan's acceptance mapping](plan.md#test-plan) when reviewing the owner-only pilot.
