# Pilot Readiness Checklist — Chat-attached dashboards v0.1

**Purpose**: Review the clarity, coverage, and consistency of the requirements before task breakdown.

**Created**: 2026-12-04

**Feature**: [Specification](../spec.md) · [Implementation plan](../plan.md) · [HTTP contract](../contracts/http.md)

**Review ownership**: Mark an item `[x]` once the reviewer determines that the written requirement meets the criterion.

## Requirement completeness

- [x] CHK001 Is the v0.1 scope explicit about when a dashboard becomes attached and which template, widgets, and display presets are available? [Completeness, Spec FR-001–FR-002 and Assumptions and Scope Boundaries]
- [x] CHK002 Are the supported chat and direct controls described field by field, with enough detail to determine when the two paths are equivalent? [Completeness, Spec FR-003–FR-004, Constitution Principle I]
- [x] CHK003 Are the eligible starter, follow-up, and trip-detail suggestions defined, including when a suggestion fills a draft and when a suggestion is hidden? [Completeness, Spec FR-005 and Edge Cases]
- [x] CHK004 Is the hosted persistence requirement explicit about which trip and adoption properties are queryable and how that differs from the supported dashboard controls? [Clarity, Plan Technical Context, Data Model Hosted trip storage and Adoption and evaluation]
- [x] CHK005 Are the pilot scope boundaries explicit for history persistence, cross-device sync, and per-widget filtering or layout changes? [Completeness, Spec Assumptions and Scope Boundaries]

## Requirement clarity and consistency

- [x] CHK006 Are inclusive dates, time zone, case-insensitive text matching, the downtown group, and missing or cleared filters defined consistently? [Consistency, Spec FR-003, Data Model Fixture and dashboard data, HTTP Contract Operation semantics]
- [x] CHK007 Are sort tie-breaking, page numbering, page resets, and compound action order defined consistently for the table and summaries? [Consistency, Spec FR-004 and SC-002, Data Model Conversation and action state]
- [x] CHK008 Are the kept, reset, and pending fields identified when a chat or layout changes, a view closes, or the browser reloads in the same session? [Clarity, Spec FR-007–FR-009, Data Model Conversation and action state]
- [x] CHK009 Is the read-only dashboard method specified across the browser, API, and hosted release criteria, with a clear consequence if an ingress rejects the method? [Consistency, Constitution Principles III and V, Plan Technical Context and Milestones, HTTP Contract Requests]
- [x] CHK010 Is an eligible adoption event defined consistently for direct controls, sent suggestions, compound prompts, zero-result filter changes, no-ops, retries, and refreshes? [Consistency, Spec FR-010 and SC-007, Planning Inputs Adoption instrumentation, Data Model Adoption and evaluation]

## Scenario and edge case coverage

- [x] CHK011 Are the initial, alternate direct-control, and return-to-chat flows defined with specific expected dashboard and trip-detail outcomes? [Coverage, Spec Stories 1–4 and SC-001–SC-005]
- [x] CHK012 Do the requirements distinguish ambiguous or unsupported prompts, invalid filters, unknown trips, and valid queries with zero matches? [Coverage, Spec FR-006 and Edge Cases, HTTP Contract Operation semantics]
- [x] CHK013 Are the state and feedback requirements clear for a late reply from another chat, a stale reply in the same chat, and a partially failed compound action? [Coverage, Spec Story 4 and Edge Cases, Data Model Conversation and action state]
- [x] CHK014 Are the expected user-visible state, retry behavior, and source attribution documented when the dashboard query or trip lookup fails? [Recovery, Spec FR-006 and Edge Cases, HTTP Contract Operation semantics]
- [x] CHK015 Is the outcome defined when a dashboard action succeeds but the adoption event is delayed, fails, or is replayed after a restart? [Recovery, Data Model Adoption and evaluation, Planning Inputs Adoption instrumentation]
- [x] CHK016 Are initial seed, repeat seed, mismatched fixture, and failed rollout requirements explicit about which data version remains active and what happens to existing adoption records? [Recovery, Gap, Plan Milestone 3, Data Model Hosted trip storage, Quickstart Model and pilot validation]

## Non-functional requirements

- [x] CHK017 Are the model selection criteria explicit about what qualifies the preferred typed decision model and what decision is required if it falls short? [Clarity, Spec SC-008, Plan Milestone 2, Research Assistant model and eval]
- [x] CHK018 Are the eval case dimensions, grading rules, critical-case pass threshold, and required correctness, latency, and cost evidence specified enough to compare the candidates? [Measurability, Spec SC-008 and SC-011, Plan Milestone 2, Planning Inputs Model selection and evals]
- [x] CHK019 Is warm Send-to-dashboard p95 measured from defined endpoints, with the 2.5-second target and 4-second ceiling distinguished and cold starts reported separately? [Measurability, Spec SC-011, Plan Technical Context]
- [x] CHK020 Is the US$10 monthly ceiling defined across database, hosting, registry, logs, and model spend, with documented assumptions and a way to check actual costs? [Measurability, Spec SC-010 and Assumptions and Scope Boundaries, Plan Milestone 3]
- [x] CHK021 Are keyboard navigation, focus on opening and closing trip details, the iPhone keyboard flow, and the wide and narrow layout expectations specific enough to review? [Coverage, Spec FR-007–FR-009 and SC-005, Planning Inputs Tests and CI, Quickstart Browser demo]
- [x] CHK022 Are owner access, signed-out and other-account denial, and the read-only smoke identity requirements consistent across the spec, plan, and interface contract? [Consistency, Spec FR-011 and SC-009, Plan Azure identity and access, HTTP Contract introduction]
- [x] CHK023 Are the allowed actions and scopes specified for each deployment, registry, runtime, datastore, inference, and smoke identity, with boundaries on credential fallback? [Completeness, Plan Azure identity and access, Planning Inputs Azure delivery]
- [x] CHK024 Are the adoption data exclusions and access limits clear, and are retention or disposal expectations documented for the owner-only pilot? [Completeness, Gap, Spec FR-010, Data Model Adoption and evaluation]

## Dependencies and acceptance evidence

- [x] CHK025 Are the prerequisite identity bootstrap, database free-tier eligibility, model quota, and spending review clearly distinguished from steps owned by the deploy workflow? [Dependencies, Plan Milestone 3, Planning Inputs Azure delivery, Research Queryable persistence on Azure]
- [x] CHK026 Does the plan define what evidence is sufficient for literal dashboard requests through the real hosted ingress and for querying persisted non-key properties? [Acceptance Criteria, Plan Milestone 3, Quickstart Model and pilot validation]
- [x] CHK027 Are the local stub, live-model comparison, and hosted checks assigned to separate milestones with clear completion conditions and failure boundaries? [Acceptance Criteria, Constitution Principle V, Plan Milestones, Planning Inputs Tests and CI]

## Notes

- Leave items unchecked while the reviewer is evaluating them or the requirement still needs work.
- Spec Kit's implementation step reads these review markers. The built-in [requirements checklist](requirements.md) follows a separate lifecycle.

## Delegated review — 2026-12-04

**Initial result**: 16 of 27 requirements-quality criteria satisfied. The 11 findings below were resolved in the follow-up.
The marks reflect the written requirements. Live service, model, and browser results are
tracked as acceptance evidence for implementation.

| Item | Finding |
| --- | --- |
| CHK002 | The spec enumerates chat sort, paging, and chart-mode actions. The direct filter fields and trip drawer are explicit, but the direct controls for sort, paging, and chart mode need to be named to make the equivalence requirement testable. [Spec FR-003–FR-004](../spec.md#functional-requirements) · [Browser demo](../quickstart.md#browser-demo) |
| CHK003 | The Weekend rides starter and trip-detail pill have clear rules. Other contextual pills lack a small availability rule or examples tied to state, such as showing Next page only when another page exists. [Spec FR-005](../spec.md#functional-requirements) |
| CHK008 | Reload clears pending requests, and switching chats restores committed dashboard data. The documents do not explicitly say whether the draft, suggestion origin, and an open trip drawer or layout restore after reload or close. [Conversation and action state](../data-model.md#conversation-and-action-state) |
| CHK014 | Failed reads preserve the previous view and can be retried. The documents do not specify whether retry restores the original UI/chat source and suggestion marker. [Spec edge cases](../spec.md#edge-cases) · [HTTP operation semantics](../contracts/http.md#operation-semantics) |
| CHK015 | Replaying the same event ID is safe and a telemetry failure leaves the dashboard change intact. Retry limits and whether unsent events survive a browser reload are unspecified. Deduplication on the server does not define delivery before the event reaches it. [Adoption and evaluation](../data-model.md#adoption-and-evaluation) |
| CHK016 | Seed integrity is checked before activation and reruns preserve existing records. The documents do not specify what happens to the serving revision if the post-deploy smoke fails. Make previous revision and dataset retention explicit. [Azure pilot](../plan.md#3-azure-pilot) · [Hosted trip storage](../data-model.md#hosted-trip-storage) |
| CHK017 | The comparison and fallback review are defined. The 90% overall correctness gate is still proposed, so the typed model's release qualification is not fully settled. [Model evaluation](../plan.md#2-model-evaluation) |
| CHK018 | The eval report and deterministic scoring are defined. The case record has a criticality field, but the docs do not define which scenarios must be tagged critical or which runs count toward the release result. [Adoption and evaluation](../data-model.md#adoption-and-evaluation) · [Model selection and evals](../planning-inputs.md#model-selection-and-evals) |
| CHK020 | The US$10 ceiling and cost categories are clear. The plan leaves expected usage and the actual-spend review method to the pre-provisioning check. These details are pending for the hosted pilot. [Success criteria](../spec.md#measurable-outcomes) · [Azure pilot](../plan.md#3-azure-pilot) |
| CHK021 | Device classes, keyboard use, and drawer focus are in scope. The focus destination on open and the return target on close are unspecified. [Tests and CI](../planning-inputs.md#tests-and-ci) · [Browser demo](../quickstart.md#browser-demo) |
| CHK024 | Events have restricted fields and owner-only reporting. The docs give no retention period or pilot-end deletion rule. [Adoption and evaluation](../data-model.md#adoption-and-evaluation) |

The second pass confirmed that the plan already makes an ingress rejection a release gate
(CHK009), separates the 2.5-second warm p95 target from the 4-second ceiling (CHK019), and
requires both real-ingress protocol evidence and non-key database queries (CHK026). Those checks
are marked satisfied for requirements quality.

## Follow-up review — 2026-12-04

**Result**: 27 of 27 requirements-quality criteria satisfied.

- CHK002, CHK003, CHK008, CHK021 — [Functional requirements](../spec.md#functional-requirements)
  name direct controls, contextual suggestion rules, reload state, and drawer focus.
- CHK014, CHK015 — [Data model](../data-model.md#conversation-and-action-state) and
  [adoption behavior](../data-model.md#adoption-and-evaluation) specify retry attribution,
  replay limits, and the session boundary for unsent events.
- CHK016, CHK020 — The [Azure pilot plan](../plan.md#3-azure-pilot) documents rollback,
  data preservation, cost-estimate inputs, and the actual-spend review.
- CHK017, CHK018 — The [eval plan](../plan.md#2-model-evaluation) sets the approved
  90% overall and all-critical gates and defines critical case groups and the release run.
- CHK024 — The [adoption data model](../data-model.md#adoption-and-evaluation) records
  the owner's choice to retain recorded events without automatic expiry during the PoC.

These marks cover written requirements. The hosted cost estimate, rollback rehearsal,
model eval, and device checks still require execution in their respective milestones.
