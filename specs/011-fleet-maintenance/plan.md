# Implementation plan for Fleet maintenance

**Branch** `011-fleet-maintenance`
**Date** December 13, 2026
**Spec** [Fleet maintenance](spec.md)

## Summary

Add Fleet maintenance to the existing chat dashboard picker. Show status counts, a short My priorities queue, all accessible work, and a service-job slideout. Use synthetic shops and people in Cosmos. Keep Fleet-specific rules in a C# vertical slice and keep the existing workspace, assistant transport, and deployment pipeline.

The picker and chat share a shop-scoped list of distinct assignees across job, checklist, and parts-order assignments. That list covers all visible work, including rows on later pages. A single-person request can ask for clarification. Explicit starts-with and contains groups resolve all matching permitted IDs. Query and paginate work after resolving the filter.

## Technical context

| Area | Plan |
| --- | --- |
| Runtime | Existing React and assistant-ui workspace and ASP.NET Core Minimal APIs on .NET 10. Use the existing vertical slice conventions and CSharpier. |
| Data | One new maintenance container in the existing Cosmos database. Partition by fictional shop ID. Seed a matching local fixture. |
| Client state | Use the current chat and dashboard revision flow. Add a Fleet state variant and keep Fleet transcript and pending raw text in memory. |
| Models | Use the existing model-backed assistant endpoint and a Fleet-specific catalog of typed intents. Use the current single-call GPT-5.6 Luna deployment as the pilot baseline. Run the same provider-neutral application contract with a deterministic stub locally. |
| Observation | Add approved field IDs, filter operators, and sort directions to success-only adoption data. Keep the existing PoC sink. Carry the same event shape to Application Insights where already approved. |
| Testing | Spec acceptance cases, C# and TypeScript unit tests, HTTP and data-path integration tests, Playwright, and MLflow with deterministic synthetic scorers. |
| Scale | One authorized shop per dashboard view. Use a bounded synthetic fixture with multiple shops and at least 100 matching jobs behind the initial page in one shop. Reject partial data. Report p50 and p95 for dashboard and assignee reads separately from model interpretation and report Cosmos request units per read. Record cold and warm runs before drawing conclusions about scale. |
| Target | Local demo plus the existing owner-only Azure PoC. Verify the browser route through the established HTTP/2 ingress. Cover iPhone-size WebKit and desktop Chromium in CI. |

## Constitution check

- **Chat and UI parity.** Both sources use the same field registry, assignee resolver, current filters, and sort rules. Suggestion pills fill editable prompts.
- **Conversation ownership.** Both dashboard types use the existing picker and one attachment per chat. Validate the template, shop, and revision before committing a response.
- **Validated actions.** Filter, sort, page, and open actions affect a read-only view. Invalid, stale, ambiguous, and unauthorized operations leave the committed view intact.
- **Responsive design.** Keep the current split and expanded modes. Verify the picker, table, slideout, focus return, and keyboard handling on desktop and mobile.
- **Verification.** Run the fixture and deterministic cases first. Run the model replay and Azure route checks as separate gates. Track tests to functional requirements and success criteria.
- **Deployment.** Use the existing required PR check and infrastructure pipeline. Merge deploys directly to the owner-only pilot. Keep the original Bike-share routes, data, and eval thresholds. Review expected usage before creating the maintenance container.

Post-design check passed. The [API contract](contracts/dashboard.md) covers the shared route and authorization. The [data model](data-model.md) defines state and ordering. The [quickstart](quickstart.md) covers fixture, browser, cloud and live model verification. The synthetic fixture limit bounds the first implementation and is not a claim about work data performance.

## Project structure

```text
specs/011-fleet-maintenance/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/dashboard.md
└── quickstart.md

backend-dotnet/Features/Maintenance/
backend-dotnet/Features/Dashboard/Query/
backend-dotnet/Features/Assistant/Interpret/
backend-dotnet-tests/
frontend/src/dashboard/
frontend/src/chat/
fixtures/
e2e/port/
e2e/maintenance-eval/
infra/
.github/workflows/
```

Use the current dashboard `QUERY` route with a strict template discriminator and add Fleet-specific handlers for query, assignee options, and job detail. Keep the current Bike request and projection valid. Use the existing chat endpoint with a Fleet-specific dashboard context and action allowlist. The model interprets wording. The app calculates status, priority, matching IDs, and visible work.

## Delivery sequence

1. Define the synthetic fixture, fixed reference day, visibility profiles, and golden outcomes. Start with failing domain and HTTP tests that encode the scenarios below.
2. Deliver the deterministic backend slice. Resolve the authorized shop, compute jobs and personal priorities, implement exact data filtering and sorting before pagination, and expose the authorized assignee option list.
3. Wire the dashboard into the picker. Add cards, the two queues, field controls, the slideout, and the Waiting on me suggestion. Verify UI and chat parity with the stub before enabling live Fleet interpretation.
4. Extend the shared adoption event with approved metadata and test the collected data for text leakage. Seed the Cosmos fixture and run the owner pilot checks.
5. Add MLflow scoring against the app contract. Compare Fleet prompt revisions on the same synthetic cases, then replay Bike-share as a regression check.

## Test plan

| Layer | Required coverage |
| --- | --- |
| Spec acceptance | Give every FR-001 through FR-013 and SC-001 through SC-006 a named test or documented check. Use expected row IDs, card counts, statuses, and exact filter/sort state from independently calculated fixture outcomes. |
| C# domain units | Table-driven tests for each status and priority rule, overlapping states, work that can continue, date boundaries, missing dates, completed actions, two actions on one job, aggregate child filters, and ranking ties. |
| Name resolution | Full name, exact display-name collisions, unique and ambiguous fragments, case-insensitive prefix and contains with different ID sets, surname-only lookup, empty input, no match, duplicate assignments on multiple jobs or child types, large groups, and empty/failing/incomplete lookups. |
| Access and privacy | Two shops with overlapping names plus a viewer with restricted jobs in one shop. Verify the picker, clarification, rows, totals, details, and changes in access never expose unauthorized work or people. Inject unique marker strings and assert absence from adoption events, logs, traces, captured URLs, and exported reports. |
| API and integration | Check every allowed filter operator and every sortable field in both directions with nulls and ties. Cover filter-before-page, first-five personal jobs, page reset, over-limit cases, production-like store failure, Cosmos continuation, duplicate IDs, and template-discriminator mismatch. Re-run existing Bike, JSON, SSE, and adoption contracts. |
| Frontend units | Status badge and counts, picker query and paging, preserving filters during clarification, sort and filter parity, stable revision checks, and a no-op or failed change producing zero adoption events. |
| Playwright | Desktop and iPhone WebKit flows for attaching both templates in separate chats, switching chats during a pending response, paging before assignee lookup, prefix/contains groups, protected results, keyboard-accessible picker options, detail focus and return, and slow or interrupted SSE. Exercise desktop laptop sizes already covered by the repository. |
| MLflow | Fixed-state cases for every operation and at least 12 independently written conversations of three or four turns covering scope, deadlines, named assignees, explicit groups, and correction turns. Track exact outcome, unauthorized or unintended changes, final state, latency, and available model usage. Run each critical live scenario three times within the release request cap. |
| Azure pilot | Prove repeatable seed, original Bike route, Fleet QUERY and details through authorized HTTP/2 ingress, no prompt content in collected telemetry, and valid cross-shop denial. |

Generate repetitive filter and sort cases from the field registry and assert known ordered results. Hand-author adversarial fixtures for shop membership, overlapping statuses, and history-dependent chat behavior. A generated case count is useful only when the assertions would catch a wrong result.

Use separate capability and access checks. The reference corpus must include a single clear name, two visible people sharing a first name, two people with identical display names but different labels, a surname-only contains match, and a lookalike in a hidden shop. Include multiple visible assignments for the same person and roles on different children so distinct-person and same-child assertions can each fail independently. Hold back a subset of conversations for evaluation after prompt edits.

Use these acceptance checks as traceability anchors when writing tasks.

| Acceptance check | Requirements |
| --- | --- |
| Attach in two chats and restore each view | FR-001, FR-010 |
| Compare cards and both queues against the scoped fixture | FR-002, FR-003, FR-006, FR-007, SC-001 |
| Compare direct and chat filters, ordering, and pages | FR-004, FR-005, FR-008, FR-013, SC-002 |
| Explain a blocked job and return focus on close | FR-003, FR-007, FR-010, SC-004 |
| Resolve an ambiguous assignee, complete a group, and reject a forbidden shop | FR-002, FR-008, FR-013, SC-003 |
| Replay the blocked-jobs demo, then inject an unresolved filter and a later detail failure to verify both outcomes | FR-008, FR-009, SC-005 |
| Reconcile successful events and scan captured runtime telemetry | FR-011, FR-012, FR-013, SC-006 |

Deterministic checks remain PR gates. Deploy the owner-only PoC directly on merge. Run pilot smoke checks, the budget-capped live replay, and the laptop and phone demo after deployment. Treat critical failures, unauthorized disclosure, and unintended changes as failed verification and record the follow-up needed. Keep the run ID and case-level report with the release evidence. The existing owner-access and telemetry boundaries apply throughout.
