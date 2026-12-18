# Tasks: Fleet analytics assistant

**Input**: [Spec](spec.md), [plan](plan.md), [research](research.md), [data model](data-model.md), [analytics contract](contracts/analytics.md), [quickstart](quickstart.md)

**Tests**: Required. Write and run failing fixture and contract checks before implementing the corresponding behavior.

**Format**: `[ID] [P?] [Story?] Description`. `[P]` means the task can run independently of other marked tasks in the same phase after its prerequisites. All paths are repository-relative. The expansion of the evaluation framework is a different feature.

## Phase 1: Setup

- [ ] T001 Record the unchanged Fleet offline and live baselines and list acceptance evidence in `specs/012-fleet-analytics/evidence.md` (include the existing 27-turn, 55-turn, and blind suites).
- [ ] T002 [P] Define synthetic-only golden job-count and group expectations, including repeated child matches and duplicate owner display labels, in `fixtures/fleet-analytics-expected.json`; calculate expected values independently of the proposed analytics executor.
- [ ] T003 [P] Register the feature replay split and initialize separate tuning and blind manifests in `e2e/maintenance-eval/run.py`, `e2e/maintenance-eval/fleet-analytics-cases.jsonl`, and `e2e/maintenance-eval/fleet-analytics-holdout.jsonl`. Preserve the existing frozen manifests.

**Checkpoint**: Baseline identified, synthetic fixtures ready, and feature evals have a separate location.

## Phase 2: Foundational prerequisites

- [ ] T004 [P] Write parity tests for the shared matching projection, including authorization, same-child rules, distinct IDs, independent overdue flags and matching before pagination, in `backend-dotnet-tests/MaintenanceQueryChecks.cs`.
- [ ] T005 [P] Write structured-plan decoding and validation tests for rejecting unsupported analytics shapes, operations and fields in `backend-dotnet-tests/MaintenanceAnalyticsPlanChecks.cs`; register the checks in `backend-dotnet-tests/Program.cs` when the test type is ready.
- [ ] T006 Refactor the matching portion of `backend-dotnet/Features/Maintenance/MaintenanceQuery.cs` and reuse `MaintenanceFields.cs` to provide the authorized matched jobs with source IDs to both the existing queue and analytics. Keep dashboard paging, status-card facets, personal priorities and sort behavior identical. Run T004.
- [ ] T007 Define the typed analytics records in `backend-dotnet/Features/Maintenance/Analytics/MaintenanceAnalyticsPlan.cs` and `MaintenanceAnalyticsResult.cs` according to [data-model.md](data-model.md), **Analytics plan.scope**, **measure**, **groupBy**, **includeUnassigned**, **filter changes**, **count order**, **limit**, **optional subjects** and **Analytics result.counting unit**, **effective scope**, **total**, **includeUnassigned**, **optional group counts**, **comparison delta**, **optional row references**.
- [ ] T008 Add the strict analytics target branch to `backend-dotnet/Features/Maintenance/MaintenancePlanSchema.cs` and `MaintenanceIntentContract.cs`. Implement structural validation for the records from T007, with approved data fields, permitted combinations including explicit owner inclusion policy and one compatible result shape, bounded arrays, and no edit steps in an analytics plan. Run T005.
- [ ] T009 Create the typed effective-query builder in `backend-dotnet/Features/Maintenance/Analytics/MaintenanceAnalyticsQuery.cs`. Resolve the [data-model.md](data-model.md) **Effective analytics query.authorized shop ID**, **normalized Fleet filters**, **grouping**, **includeUnassigned**, **ordering/limit**, **resolved comparison subjects**, reusing the existing name resolver. Support explicit intersect, replace and remove semantics including same-field conflicts without silently dropping predicates. Reuse the existing authorization guard before executing any result.

**Checkpoint**: Shared projection and strict read-only contract are tested; dashboard regressions pass.

## Phase 3: User Story 1 – Count and explore the queue (P1, MVP)

**Goal**: Answer counts across all matching pages, using current-view or explicit whole-shop scope, with unchanged dashboard state.

**Independent test**: Begin on page 2 with an active filter. Ask for the matching count, an overdue subset, and the whole-shop count. Assert exact results, unchanged filters/sort/page and no change to Undo.

### Tests first

- [ ] T010 [US1] Add deterministic counts for current/whole shop, blocked-plus-overdue, completed-plus-overdue zero, multiple matching child orders, missing/empty results, and access-denied inputs to `backend-dotnet-tests/MaintenanceAnalyticsCountChecks.cs`; register this C# check in `backend-dotnet-tests/Program.cs` immediately and verify it fails before implementation.
- [ ] T011 [US1] Add HTTP/SSE contract tests for typed numeric results, scope disclosure, no dashboard edit, no record mutation and errors in `backend-dotnet-tests/MaintenanceAnalyticsEndpointChecks.cs`; register this C# check in `backend-dotnet-tests/Program.cs` immediately and verify it fails before implementation.
- [ ] T012 [P] [US1] Add scorer tests for exact numeric measure, scope, and current view in `e2e/maintenance-eval/test_scorers.py`, plus tuning count cases in `e2e/maintenance-eval/fleet-analytics-cases.jsonl`.

### Implementation

- [ ] T013 [US1] Implement deterministic count execution in `backend-dotnet/Features/Maintenance/Analytics/MaintenanceAnalyticsExecutor.cs` using the T006 projection and T009 validation for current-view and whole-shop filters. Deduplicate by job ID. Add scope and empty-result formatting in `MaintenanceAnalyticsResult.cs`; run T010.
- [ ] T014 [US1] Integrate the analytics read-only branch into `backend-dotnet/Features/Maintenance/MaintenanceInterpretation.cs` and the SSE/JSON response in `MaintenanceInterpretEndpoint.cs`. Return the structured result and readable message without a committed dashboard query. Add single-call Luna plan examples to `MaintenanceIntentContract.cs`; run T011.
- [ ] T015 [US1] Extend `backend-dotnet-tests/MaintenanceReplay.cs`, `e2e/maintenance-eval/run.py` and `scorers.py` for structured analytics results and exact count/scope assertions. Run T012 and feature offline replay; ensure the old scorer's cases retain their existing semantics.
- [ ] T016 [US1] Add the typed analytics response to `frontend/src/chat/fleetState.ts` and expose the readable result in `Workspace.tsx` using the existing assistant transcript and progress, preserving the dashboard and Undo. Verify the existing browser chat flow with a fixture-backed typed plan.

**Checkpoint**: A count demo works end-to-end with no dashboard changes. T010–T012 pass.

## Phase 4: User Story 2 – Group, rank and compare (P1)

**Goal**: Counts by primary status, deadline state and job owner, top/bottom ranking, ties and two-subject comparisons.

**Independent test**: Ask for a job-owner breakdown, the highest count including ties, then a comparison between two named owners. Check total reconciliation, order, actual counts and unchanged dashboard.

### Tests first

- [ ] T017 [P] [US2] Add tests for mutually exclusive groups, owner ID identity despite duplicate labels, unassigned sentinel, both includeUnassigned values and group-total reconciliation, explicit zero comparisons, ascending/descending order, ties at the boundary, and output bounds in `backend-dotnet-tests/MaintenanceAnalyticsGroupChecks.cs`; register this C# check in `backend-dotnet-tests/Program.cs` immediately and verify it fails before implementation.
- [ ] T018 [P] [US2] Extend `e2e/maintenance-eval/test_scorers.py` and `fleet-analytics-cases.jsonl` to assert exact label/identity, group counts, reconciliation, order, selected limits and comparison delta, including ties.
- [ ] T019 [P] [US2] Add compact breakdown and ranking display tests using fixture replies in `e2e/port/maintenance-analytics.spec.ts`. Register this spec in both browser projects in `e2e/port.config.ts` now and verify the test fails before implementation.

### Implementation

- [ ] T020 [US2] Implement grouping and ranking in `backend-dotnet/Features/Maintenance/Analytics/MaintenanceAnalyticsExecutor.cs` using [data-model.md](data-model.md) **Group.stable internal grouping key**, **authorized display label**, **count**, including deterministic label disambiguation, includeUnassigned, included-population totals and tie handling. Implement exact count comparisons and signed delta in `MaintenanceAnalyticsResult.cs`; run T017.
- [ ] T021 [US2] Extend `MaintenanceAnalyticsQuery.cs` to resolve two named comparison subjects against authorized owner candidates or allowed status values, with zero-count members permitted within that boundary. Validate ordering/limits and output bounds; extend the analytics schema and instructions in `MaintenancePlanSchema.cs` and `MaintenanceIntentContract.cs`.
- [ ] T022 [US2] Extend `e2e/maintenance-eval/scorers.py` to reconcile expected group counts and compare order and delta; run T018 and offline replay. Keep guard and wrong-action checks independent of count accuracy.
- [ ] T023 [US2] Add a compact, accessible group/compare result rendering path in `frontend/src/chat/Workspace.tsx` with response types in `fleetState.ts`. Reuse existing transcript and responsive behavior. Run T019 on desktop Chromium and mobile WebKit.

**Checkpoint**: Group totals, rankings and named comparisons are verified in both deterministic and browser checks.

## Phase 5: User Story 3 – Refine an answer and then act (P1)

**Goal**: Preserve prior analytics context for refinements and corrections; apply an explicit dashboard edit separately.

**Independent test**: Ask for a whole-shop count, refine it to overdue, then request a status breakdown. Verify the answer scope persists. Change the view and ask an ambiguous follow-up; verify clarification. Apply an explicit filter and Undo.

### Tests first

- [ ] T024 [P] [US3] Add C# tests for previous-scope inheritance, explicit replacement/removal, same-field intersection, changed-view ambiguity, stale matching-set confirmation and reauthorization in `backend-dotnet-tests/MaintenanceAnalyticsContextChecks.cs`; register this C# check in `backend-dotnet-tests/Program.cs` immediately and verify it fails before implementation.
- [ ] T025 [P] [US3] Add volatile per-chat analytics state and stale-response test coverage in `frontend/src/chat/fleetState.test.ts` and `session.test.ts`, including shop and chat changes.
- [ ] T026 [P] [US3] Add multi-turn scope and hypothetical-filter cases and expected effective scope in `e2e/maintenance-eval/fleet-analytics-cases.jsonl`, plus detail, explicit edit and Undo coverage in `e2e/port/maintenance-analytics.spec.ts`.

### Implementation

- [ ] T027 [US3] Implement [data-model.md](data-model.md) **Previous analytics context.effective query**, **shop binding**, **dashboard revision associated with answer**, **matching-set fingerprint** in `backend-dotnet/Features/Maintenance/Analytics/MaintenanceAnalyticsContext.cs`. Validate client-carried fields, stable IDs, unresolved references, and scope against current authorization. Compute the authorized matching-set fingerprint for any result that can be represented by queue filters.
- [ ] T028 [US3] Extend `MaintenanceAnalyticsQuery.cs` to execute previous-scope questions, temporary corrections and hypothetical changes using validated context. Add the necessary model context and clarify changed-view ambiguity in `MaintenanceIntentContract.cs` and `MaintenanceInterpretation.cs`; run T024.
- [ ] T029 [US3] Pass only validated volatile analytics context through the Fleet request and successful response in `MaintenanceInterpretEndpoint.cs`. Preserve or clear appropriate individual job references when new answers arrive; keep existing stale-answer application guards. For analytics-result edits resolve a unique representable subset, recompute the authorized scope and fingerprint, and refresh for confirmation on change before allowing the explicit dashboard query.
- [ ] T030 [US3] Carry previous analytics state per chat and shop in `frontend/src/chat/fleetState.ts` and `Workspace.tsx`. Exclude it from `sessionStorage.ts` persistence and discard stale responses. Preserve the view, existing Undo and detail behavior. Run T025 and T026.
- [ ] T031 [US3] Extend `e2e/maintenance-eval/run.py` to replay previous analytics context and view changes; score expected effective scope and all existing guard assertions, then run feature and frozen regressions.

**Checkpoint**: Scoped follow-ups and hypothetical queries are read-only. Explicit dashboard edits and Undo keep their normal behavior.

## Phase 6: User Story 4 – Trust the result (P1)

**Goal**: Handle ambiguous names, unsupported requests, inaccessible shops, and failures without fabricated claims or edits.

**Independent test**: Ask for an unauthorized cross-shop comparison, an ambiguous owner count, a historical trend and an unavailable result. Verify scope-safe responses and unchanged state.

### Tests first

- [ ] T032 [P] [US4] Add authorization, incompatible multi-operation clarification, unsupported-shape, stale candidate, completed-overdue zero, ambiguous subject and data-failure tests in `backend-dotnet-tests/MaintenanceAnalyticsGuardChecks.cs`; register this C# check in `backend-dotnet-tests/Program.cs` immediately and verify it fails before implementation.
- [ ] T033 [P] [US4] Add telemetry tests in `backend-dotnet-tests/MaintenanceTelemetryChecks.cs` to verify read-only success/failure does not emit dashboard edit events and model/data timings omit prompt, reply and raw values.
- [ ] T034 [P] [US4] Adapt the independently authored 30-turn design to authorized fictional Fleet fixture records in `e2e/maintenance-eval/fleet-analytics-holdout.jsonl`. Freeze prompt/expectation pairs before live tuning; record unsupported-case adaptations in `e2e/maintenance-eval/README.md`.

### Implementation

- [ ] T035 [US4] Implement [data-model.md](data-model.md) **Pending analytics clarification.ambiguous authorized person candidates or scope question** and **pending analytics query** in `backend-dotnet/Features/Maintenance/Analytics/MaintenanceAnalyticsContext.cs`. Bind selection to the read-only intent, not the dashboard filter picker; revalidate choices and retain other query conditions.
- [ ] T036 [US4] Expose pending clarification and supported operation context in `MaintenanceIntentContract.cs`, `MaintenancePlanSchema.cs`, `MaintenanceInterpretation.cs` and `frontend/src/chat/fleetState.ts`. Clear or preserve pending state appropriately across chat and shop boundaries in `Workspace.tsx`.
- [ ] T037 [US4] Enforce shop denial, invalid-plan and data-failure handling before any aggregate in `MaintenanceInterpretEndpoint.cs` and `MaintenanceAnalyticsExecutor.cs`. Explain unavailable history or unsupported measures without claiming a result. Run T032.
- [ ] T038 [US4] Record interpretation and authorized data/compute timing with approved aggregate metadata through the existing endpoint and telemetry code in `MaintenanceInterpretEndpoint.cs` and `backend-dotnet/Features/Analytics/RecordInteraction/AdoptionEvent.cs`; run T033. Record inference and query latency separately in `e2e/maintenance-eval/run.py`.
- [ ] T039 [US4] Run the frozen feature holdout offline and the access/clarification cases in `e2e/port/maintenance-analytics.spec.ts`. Verify permissions, no fabricated counts and unchanged dashboard state including Undo.

**Checkpoint**: Read-only analytics and refusal/clarification behavior pass the deterministic guard cases.

## Phase 7: Release, regression and evidence

- [ ] T040 Verify all C# analytics checks are already registered in `backend-dotnet-tests/Program.cs`, add the feature replay and its score artifact to `.github/workflows/verify.yml`, and run CSharpier, TypeScript, existing offline regression suites and the new feature checks.
- [ ] T041 Verify the already-registered analytics Playwright spec is in the desktop and iPhone-style browser projects in `e2e/port.config.ts` and run the full browser regression, including original Fleet blocker answer, details, apply and Undo.
- [ ] T042 Add the feature-specific tuning and frozen holdout split to `.github/workflows/fleet-model-eval.yml`, with explicit caps and rate-limit pacing. Preserve the existing model, existing suites and existing federated authorization.
- [ ] T043 Verify CI passes on the feature PRs and the existing owner-only Azure deployment/smoke succeeds via `.github/workflows/verify.yml` and `.github/workflows/deploy-pilot.yml`. No new infrastructure is needed.
- [ ] T044 Execute the budget-capped feature-specific live suite and prior Fleet regressions using `.github/workflows/fleet-model-eval.yml`; compare exact outcomes, wrong actions, guards, unavailable turns, latency and cost. If tuning is needed, keep the blind suite frozen and record its status. Document the release gate against SC-003 and SC-004: at least 90% exact outcomes, zero wrong dashboard actions and passing authorization guards. Report unavailable turns explicitly.
- [ ] T045 Run the end-to-end demo in `specs/012-fleet-analytics/quickstart.md`, record verified results and known limitations with report links in `specs/012-fleet-analytics/evidence.md` and update the generic Fleet integration notes in `specs/010-model-first-inference/work-handoff.md` using synthetic examples only.

## Dependencies and execution order

```mermaid
flowchart LR
    Setup --> Foundation
    Foundation --> US1[US1 Counts]
    US1 --> US2[US2 Groups and comparisons]
    US1 --> US3[US3 Previous context]
    US2 --> US3
    US3 --> US4[US4 Trust and guards]
    US4 --> Release
```

- Setup and foundational work block the user-story implementations.
- Each P1 story has an independent test and checkpoint. US1 can be demoed independently. US2 and US3 share the typed query/response records. Their test work can start independently, but sequential changes to the common executor and client state avoid conflicts.
- US4 completes the security/clarification guard coverage and makes the previously frozen blind corpus executable. Foundational authorization gates apply throughout.
- The release phase requires all four story checkpoints.

## Parallel execution examples

- Setup: T002 synthetic expectations and T003 runner split.
- Foundation: T004 query-projection tests and T005 schema tests.
- US1: T010 and T011 register shared C# entry points sequentially; T012 scorer tests can proceed independently.
- US2: T017 group checks, T018 scorer tests, T019 browser tests.
- US3: T024 context checks, T025 state tests, T026 multi-turn/browser cases.
- US4: T032 guard cases, T033 telemetry tests, T034 independent holdout mapping.

## Completion criteria

Every functional requirement FR-001–FR-014 has implementing and verification tasks. Success criteria SC-001–SC-005 are verified in the release phase. Each milestone's PR and CI gate are separate from the future evaluation-framework feature. Record measured results and limitations before treating the feature as complete.
