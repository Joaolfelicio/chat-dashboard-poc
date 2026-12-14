# Fleet maintenance design readiness checklist

**Purpose** Review the requirements and contracts before drafting implementation tasks.

**Created** December 13, 2026

**Feature** [Spec](../spec.md) · [Plan](../plan.md) · [Contracts](../contracts/dashboard.md)

**Review ownership** A checked item records a reviewer finding about the written requirements. It does not record an implementation pass.

## Scope and workflow

- [ ] CHK001 Are the dashboard boundaries and the existing Bike-share compatibility requirements explicit? [Completeness, Spec §FR-001, Plan §Constitution check]
- [ ] CHK002 Are eligibility for My priorities, the five-row limit, and the difference from All accessible work defined? [Clarity, Spec §FR-002–FR-005]
- [ ] CHK003 Is one row per job consistent with multiple qualifying actions and the detail view? [Consistency, Spec §FR-003, User stories 1 and 3]
- [ ] CHK004 Are the meaning and precedence of headline status, deadline badges, status cards, and overdue filtering defined? [Consistency, Spec §FR-006–FR-007, SC-001]
- [ ] CHK005 Can deadline ordering be verified for equal deadlines, missing dates, and the boundary at shop-local midnight? [Measurability, Spec §Draft status and priority rules, Data model §Derived values]
- [ ] CHK006 Are the scope and editable behavior of Waiting on me clear? [Clarity, Spec §FR-008, User story 4]

## Filters, names, and pagination

- [ ] CHK007 Are the filter operator families, valid sort fields, null placement, and tie order specified consistently? [Consistency, Spec §FR-004–FR-005, Contracts §Dashboard read]
- [ ] CHK008 Is the requirement that multiple criteria on one child type match the same child unambiguous? [Clarity, Spec §FR-004, User story 2]
- [ ] CHK009 Are full-scope, deduplicated assignee options defined independently of the work queue page, sorting, and other filters? [Completeness, Spec §FR-013, Contracts §Assignee options]
- [ ] CHK010 Are the exact-name, name-fragment, duplicate-name, and no-match cases defined consistently? [Consistency, Spec §FR-013, Contracts §Assistant interpretation, Research §Display-name matching]
- [ ] CHK011 Do the requirements distinguish a single name from explicit starts-with and contains groups, including deduplication and complete group application? [Clarity, Spec §FR-013, User story 2]
- [ ] CHK012 Is the explicit group filter request and committed representation specified for both UI and chat? [Gap, Spec §FR-013, Contracts §Dashboard read and §Assignee options]
- [ ] CHK013 Are the page reset, stable ordering across pages, and incomplete-result behaviors defined? [Coverage, Spec §FR-005, Contracts §Dashboard read]

## Access, privacy, and recovery

- [ ] CHK014 Are authorization boundaries defined for the options list, direct IDs, counts, work rows, and detail results? [Completeness, Spec §FR-002, FR-006, FR-013, Contracts §Job details]
- [ ] CHK015 Are expired choices and stale responses covered after changes to the user, scope, or dashboard revision? [Coverage, Data model §View and candidate state, Contracts §Assistant interpretation]
- [ ] CHK016 Are the permitted adoption fields, exclusions, and successful-change semantics explicit across all data collection paths? [Clarity, Spec §FR-011–FR-012, Contracts §Adoption]
- [ ] CHK017 Are Fleet browser persistence and synthetic eval artifacts distinguished from live prompt collection? [Consistency, Spec §FR-012, Data model §View and candidate state, Research §Evaluation and telemetry]
- [ ] CHK018 Are empty results and failed, cancelled, or unavailable data updates distinguished in the requirements? [Coverage, Spec §Edge cases, Contracts §Dashboard read]
- [ ] CHK019 Are keyboard navigation, focus restoration, and narrow-layout state continuity specified for the primary flows? [Coverage, Spec §FR-010, Plan §Test plan]

## Acceptance and release

- [ ] CHK020 Are the deterministic, browser, live replay, and Azure verification boundaries defined? [Completeness, Plan §Test plan, Quickstart §Test and release commands]
- [ ] CHK021 Can each functional requirement and success criterion be traced to a named acceptance check, including the requested test layers? [Traceability, Spec §Requirements and §Success Criteria, Plan §Test plan]
- [ ] CHK022 Do the evaluation requirements define hard failure conditions and separate prompt calibration from the final holdout? [Measurability, Spec §SC-003, Plan §Test plan]
- [ ] CHK023 Are the performance measurements, fixture coverage, and release model baseline explicit enough to guide tasks? [Measurability, Plan §Technical context and §Test plan]

## Notes

- Review the text of the requirements and contracts. Record implementation evidence separately.
- The existing Spec Kit requirements checklist remains a separate artifact.
