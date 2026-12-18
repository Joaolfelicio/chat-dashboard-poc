# Implementation plan for Fleet analytics

**Branch** `012-fleet-analytics-plan`  
**Date** December 17, 2026  
**Spec** [Fleet analytics](spec.md)

## Summary

Add a dedicated read-only analytics plan to Fleet chat. GPT-5.6 Luna interprets intent, scope, temporary filters, grouping, count order, limit, and named comparison subjects in a single structured call. Validate this plan and execute it against the same authorized service-job set and field rules as the dashboard. The API computes exact numbers, and produces a typed result and readable response.

The first implementation supports job counts, groups by primary status, deadline flag or job owner, ranked groups, and two-way comparisons. Personal priority ranking remains available through the existing Fleet path. It carries the last successful analytics scope for follow-ups. Existing explicit dashboard edits, blocker references, details and Undo remain available through their existing contracts.

## Technical context

| Area | Decision |
| --- | --- |
| Runtime | ASP.NET Core Minimal APIs, .NET 10, React and assistant-ui. Use the existing Fleet vertical slice and CSharpier. |
| Source data | Existing authorized Fleet access path, local fixed synthetic fixture and Cosmos snapshot in Azure. No data migration. |
| Model | Retain single-call Luna structured inference. A typed analytics branch coexists with existing dashboard and clarification branches. No language regex. |
| Execution | Reuse the Fleet field registry, scoped name resolver and filtered-job matching. Group and aggregate before pagination. Make the owner-group inclusion policy explicit and restrict a plan to one compatible aggregate result shape. Resolve person identities from eligible scoped assignments, using stable IDs internally. Count from the filtered projection, avoiding dashboard facet counts that ignore a status filter. |
| Conversation | Carry effective previous analytics state in volatile per-chat memory. Validate it against the currently authorized shop and normalized field contract on every use. Recompute and verify a referenced matching-set fingerprint before applying a previous analytics answer to the dashboard. |
| UI | Use the assistant chat transcript and current responsive layout. Show the answer scope and a readable count or compact breakdown. Supported references can open existing detail panels. |
| Testing | C# checks, HTTP/SSE, TypeScript state checks, Playwright desktop and mobile, existing MLflow runner with numeric assertions and a feature-specific blind holdout. |
| Performance | Record model and data processing p50/p95, tokens, attempts, and cost. No additional model call is required for computing or rendering results. Measure before setting latency thresholds. |
| Delivery | Existing required PR CI, merge to main, owner-only Azure smoke and bounded authorized live runs. Simulated slow data and evaluation-framework expansion are separate milestones. |

## Constitution check

- Chat and dashboard queries share the same filter and access semantics. Analytics-specific aggregations are available through chat and return a visible result.
- Store the analytics context with its chat and active shop. Validate the response against the latest dashboard revision before presenting it as current.
- Validate the complete analytics plan before execution. A read-only plan cannot contain a queue edit or work-record mutation. Clarifications, data failures and invalid plans preserve the committed view and Undo.
- Preserve existing split and expanded layouts. Verify readable output and existing reference-opening behavior on desktop Chromium and iPhone-size WebKit.
- Use exact fixture-derived acceptance checks first. Run the existing offline and live model baselines and a separate feature holdout. Record failures, latency, cost, and availability.
- Use only the fictional Fleet dataset and approved telemetry metadata. Keep existing infrastructure and deployment boundaries.

Post-design checks are covered by the [analytics contract](contracts/analytics.md), [state model](data-model.md) and [validation guide](quickstart.md). No new database, infrastructure, model or deployment identity is required.

## Project structure

```text
backend-dotnet/Features/Maintenance/
backend-dotnet/Features/Maintenance/Analytics/
backend-dotnet-tests/
frontend/src/chat/
e2e/maintenance-eval/
e2e/port/
specs/012-fleet-analytics/
```

Keep HTTP handling in the existing interpretation slice. Put analytics plan validation, execution, and formatting in the Fleet analytics slice. Extract the common matching projection from the existing queue only as needed to access all matching rows and source job IDs. The existing Fleet dashboard `QUERY` contract remains its normal entry point for edits.

## Delivery sequence

1. Define exact expected analytics results for the fixture and small independent synthetic data shapes. Add failing deterministic tests for authorization, grouping, same-child predicates, and counts across pages.
2. Add the typed analytics plan, a validator and executor, and deterministic response formatting. Implement counts first, then grouping, order/limits and comparison. Test direct structured plans.
3. Connect structured inference and the response contract. Add previous analytics context and ambiguous-name handling. Reuse the existing SSE transport for progress and final result.
4. Wire volatile per-chat analytics context and compact result presentation into the workspace. Test chat and shop switching, direct dashboard edits, details and Undo.
5. Add feature-specific MLflow cases, including independently authored multi-turn questions with frozen expected counts. Retain existing manifests unchanged. Run local tests and both browser projects, then run budget-capped live evaluation and pilot smoke on the merged revision.

## Test plan

| Layer | Checks |
| --- | --- |
| C# | Distinct job counts, count before pagination, independent deadline state, same-child filtering, current/all/previous scope, owner identity and duplicate labels, tie handling, zero counts, invalid limits, empty groups, hidden work, and access changes. |
| API/SSE | Typed request and answer JSON, no injected unsupported operations, incomplete data fails, response context validated, no dashboard query on analytics answers, read-only operation does not commit adoption telemetry or consume Undo. |
| Frontend/Playwright | Count from later page, drill-down into breakdown, original filters/sort/page unchanged, previous scope follow-up after chat switch, stale response rejection, detail open and Undo regression, responsive response formatting. |
| Feature evaluation | Build a frozen set with at least 30 independently authored turns across counts, breakdowns, comparisons, inherited scopes, corrections, empty results, ambiguous names, and denied shops. Score exact counts and group identities, ordering and scope alongside existing unintended-edit and guard assertions. |
| Regression | Replay existing Bike-share and Fleet suite manifests with the same expectations. Keep cost and availability visible separately. |
| Azure | Existing release smoke, authorized access to Fleet analytics and original dashboard queries, no new infrastructure, synthetic live model replay with an explicit request cap. |

The quality target is the spec's at least 90% exact live holdout outcomes and zero wrong dashboard actions. Keep critical authorization guards strict. If a live run is rate-limited, count unavailable turns and retain the artifact. Operator additions and evaluation-framework growth remain separate scope.
