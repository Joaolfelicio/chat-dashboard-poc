# Pilot Readiness Checklist — Chat-attached dashboards v0.1

**Purpose**: Review the clarity, coverage, and consistency of the requirements before task breakdown.

**Created**: 2026-12-04

**Feature**: [Specification](../spec.md) · [Implementation plan](../plan.md) · [HTTP contract](../contracts/http.md)

**Review ownership**: Mark an item `[x]` once the reviewer determines that the written requirement meets the criterion.

## Requirement completeness

- [ ] CHK001 Is the v0.1 scope explicit about when a dashboard becomes attached and which template, widgets, and display presets are available? [Completeness, Spec FR-001–FR-002 and Assumptions and Scope Boundaries]
- [ ] CHK002 Are the supported chat and direct controls described field by field, with enough detail to determine when the two paths are equivalent? [Completeness, Spec FR-003–FR-004, Constitution Principle I]
- [ ] CHK003 Are the eligible starter, follow-up, and trip-detail suggestions defined, including when a suggestion fills a draft and when a suggestion is hidden? [Completeness, Spec FR-005 and Edge Cases]
- [ ] CHK004 Is the hosted persistence requirement explicit about which trip and adoption properties are queryable and how that differs from the supported dashboard controls? [Clarity, Plan Technical Context, Data Model Hosted trip storage and Adoption and evaluation]
- [ ] CHK005 Are the pilot scope boundaries explicit for history persistence, cross-device sync, and per-widget filtering or layout changes? [Completeness, Spec Assumptions and Scope Boundaries]

## Requirement clarity and consistency

- [ ] CHK006 Are inclusive dates, time zone, case-insensitive text matching, the downtown group, and missing or cleared filters defined consistently? [Consistency, Spec FR-003, Data Model Fixture and dashboard data, HTTP Contract Operation semantics]
- [ ] CHK007 Are sort tie-breaking, page numbering, page resets, and compound action order defined consistently for the table and summaries? [Consistency, Spec FR-004 and SC-002, Data Model Conversation and action state]
- [ ] CHK008 Are the kept, reset, and pending fields identified when a chat or layout changes, a view closes, or the browser reloads in the same session? [Clarity, Spec FR-007–FR-009, Data Model Conversation and action state]
- [ ] CHK009 Is the read-only dashboard method specified across the browser, API, and hosted release criteria, with a clear consequence if an ingress rejects the method? [Consistency, Constitution Principles III and V, Plan Technical Context and Milestones, HTTP Contract Requests]
- [ ] CHK010 Is an eligible adoption event defined consistently for direct controls, sent suggestions, compound prompts, zero-result filter changes, no-ops, retries, and refreshes? [Consistency, Spec FR-010 and SC-007, Planning Inputs Adoption instrumentation, Data Model Adoption and evaluation]

## Scenario and edge case coverage

- [ ] CHK011 Are the initial, alternate direct-control, and return-to-chat flows defined with specific expected dashboard and trip-detail outcomes? [Coverage, Spec Stories 1–4 and SC-001–SC-005]
- [ ] CHK012 Do the requirements distinguish ambiguous or unsupported prompts, invalid filters, unknown trips, and valid queries with zero matches? [Coverage, Spec FR-006 and Edge Cases, HTTP Contract Operation semantics]
- [ ] CHK013 Are the state and feedback requirements clear for a late reply from another chat, a stale reply in the same chat, and a partially failed compound action? [Coverage, Spec Story 4 and Edge Cases, Data Model Conversation and action state]
- [ ] CHK014 Are the expected user-visible state, retry behavior, and source attribution documented when the dashboard query or trip lookup fails? [Recovery, Spec FR-006 and Edge Cases, HTTP Contract Operation semantics]
- [ ] CHK015 Is the outcome defined when a dashboard action succeeds but the adoption event is delayed, fails, or is replayed after a restart? [Recovery, Data Model Adoption and evaluation, Planning Inputs Adoption instrumentation]
- [ ] CHK016 Are initial seed, repeat seed, mismatched fixture, and failed rollout requirements explicit about which data version remains active and what happens to existing adoption records? [Recovery, Gap, Plan Milestone 3, Data Model Hosted trip storage, Quickstart Model and pilot validation]

## Non-functional requirements

- [ ] CHK017 Are the model selection criteria explicit about what qualifies the preferred typed decision model and what decision is required if it falls short? [Clarity, Spec SC-008, Plan Milestone 2, Research Assistant model and eval]
- [ ] CHK018 Are the eval case dimensions, grading rules, critical-case pass threshold, and required correctness, latency, and cost evidence specified enough to compare the candidates? [Measurability, Spec SC-008 and SC-011, Plan Milestone 2, Planning Inputs Model selection and evals]
- [ ] CHK019 Is warm Send-to-dashboard p95 measured from defined endpoints, with the 2.5-second target and 4-second ceiling distinguished and cold starts reported separately? [Measurability, Spec SC-011, Plan Technical Context]
- [ ] CHK020 Is the US$10 monthly ceiling defined across database, hosting, registry, logs, and model spend, with documented assumptions and a way to check actual costs? [Measurability, Spec SC-010 and Assumptions and Scope Boundaries, Plan Milestone 3]
- [ ] CHK021 Are keyboard navigation, focus on opening and closing trip details, the iPhone keyboard flow, and the wide and narrow layout expectations specific enough to review? [Coverage, Spec FR-007–FR-009 and SC-005, Planning Inputs Tests and CI, Quickstart Browser demo]
- [ ] CHK022 Are owner access, signed-out and other-account denial, and the read-only smoke identity requirements consistent across the spec, plan, and interface contract? [Consistency, Spec FR-011 and SC-009, Plan Azure identity and access, HTTP Contract introduction]
- [ ] CHK023 Are the allowed actions and scopes specified for each deployment, registry, runtime, datastore, inference, and smoke identity, with boundaries on credential fallback? [Completeness, Plan Azure identity and access, Planning Inputs Azure delivery]
- [ ] CHK024 Are the adoption data exclusions and access limits clear, and are retention or disposal expectations documented for the owner-only pilot? [Completeness, Gap, Spec FR-010, Data Model Adoption and evaluation]

## Dependencies and acceptance evidence

- [ ] CHK025 Are the prerequisite identity bootstrap, database free-tier eligibility, model quota, and spending review clearly distinguished from steps owned by the deploy workflow? [Dependencies, Plan Milestone 3, Planning Inputs Azure delivery, Research Queryable persistence on Azure]
- [ ] CHK026 Does the plan define what evidence is sufficient for literal dashboard requests through the real hosted ingress and for querying persisted non-key properties? [Acceptance Criteria, Plan Milestone 3, Quickstart Model and pilot validation]
- [ ] CHK027 Are the local stub, live-model comparison, and hosted checks assigned to separate milestones with clear completion conditions and failure boundaries? [Acceptance Criteria, Constitution Principle V, Plan Milestones, Planning Inputs Tests and CI]

## Notes

- Leave items unchecked while the reviewer is evaluating them or the requirement still needs work.
- Spec Kit's implementation step reads these review markers. The built-in [requirements checklist](requirements.md) follows a separate lifecycle.
