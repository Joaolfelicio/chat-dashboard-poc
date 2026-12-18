# Fleet analytics assistant

**Feature Branch**: `012-fleet-analytics`

**Created**: December 17, 2026

**Status**: Approved for planning

**Input**: Extend the fictional Fleet dashboard assistant with reusable read-only analytics across the authorized service-job queue.

## Clarifications

### Session 2026-12-17

- Count distinct service jobs. Grouping by assignee means job owner in the initial analytics feature. A question about checklist or parts assignments can narrow the matching jobs using the existing assignment-scope filters.
- Overall backlog trends require historical snapshots and are a future capability. The first analytics feature uses the current authorized snapshot.
- Evaluation-framework expansion is a separate feature and milestone. This feature has ordinary acceptance, regression, and blind holdout coverage.
- When the requested grouping or scope is ambiguous, clarify before producing a count. An explicit hypothetical filter may replace that field for the answer only.

## User Scenarios & Testing

### User Story 1 – Count and explore the queue (P1)

As a fleet coordinator, I want to ask questions about the service jobs I can see so I can understand the backlog without changing the active view.

**Why this priority**: A count is a starting point for more detailed exploration and provides a verifiable base for breakdowns and comparisons.

**Independent Test**: Filter the queue, navigate to a later page, and ask how many matching jobs are overdue. Check the count against the full authorized filtered set and verify that the dashboard stays as it was.

**Acceptance Scenarios**:

1. Given the current view contains 100 matching service jobs across ten pages, when the user asks how many jobs are in the view, then the answer counts all 100 and preserves the page, sort, filters, and Undo state.
2. Given a blocked job is also overdue, when the user asks for overdue job counts, then the answer includes that job even though its primary status is Blocked.
3. Given two matching parts orders belong to one job, when the user asks how many service jobs have pending parts orders, then the job contributes once.
4. Given the dashboard has a filter, when the user asks for the count across the authorized shop, then the assistant uses the whole authorized shop for that answer and preserves the dashboard filter. The answer identifies the scope.
5. Given the current filter excludes all matching jobs, when the user asks for the matching count, then the answer is zero.

### User Story 2 – Group, rank, and compare results (P1)

As a fleet coordinator, I want to see counts by assignee or status and compare them so I can decide where to focus.

**Why this priority**: A breakdown reveals patterns that a single count cannot show.

**Independent Test**: Ask for a breakdown by job owner and for the three busiest owners. Compare the groups and counts against the fixture, then ask for a ranking under a narrower filter.

**Acceptance Scenarios**:

1. Given matching jobs have different statuses, when the user asks for a breakdown by status, then every matching job belongs to exactly one group and the counts reconcile with the total.
2. Given unassigned jobs are present, when the user asks for a job-owner breakdown, then unassigned jobs have a distinct bucket. A request for assigned owners excludes that bucket.
3. Given two owners have the same highest matching count, when the user asks who has the most jobs, then both tied owners are identified.
4. Given two named owners, when the user asks to compare their overdue job counts, then the answer reports each count and the difference, including zero and ties.
5. Given the current view has 100 matching jobs, when the user asks for the three owners with the highest counts, then the assistant orders the groups correctly and identifies the returned limit and total scope.

### User Story 3 – Refine an answer and then act (P1)

As a fleet coordinator, I want to refine an analytics answer in natural conversation and decide when to change the queue.

**Why this priority**: Follow-ups support exploration while preserving the user's view and its Undo state.

**Independent Test**: Ask for a count, refine it by an additional condition, request a breakdown, and compare the queue before and after the read-only turns.

**Acceptance Scenarios**:

1. Given the answer used the entire authorized shop, when the user asks “And how many are overdue?”, then the previous answer's scope and filters carry forward with the overdue condition added.
2. Given an overdue count, when the user says “Actually, completed jobs this time,” then the assistant distinguishes a replacement or an addition based on the requested change and clarifies if the two interpretations would differ and the request is ambiguous.
3. Given a current-view answer, when the dashboard changes before a follow-up, then the assistant clarifies the scope if the user has not established whether they mean the earlier answer or the new view.
4. Given the user asks how many jobs would match a filter, when the count returns, then the dashboard is unchanged. An explicit, independently specified filter follows the existing dashboard edit and Undo behavior. A request to apply the previous analytics result is allowed only if it can be represented by supported queue filters and the referenced scope and matching set are revalidated. A changed result is refreshed for confirmation before applying.
5. Given the previous answer references a supported result, when the user asks to open a uniquely identified job, then the authorized detail opens without changing the active queue.

### User Story 4 – Trust the result (P1)

As a fleet coordinator, I want the assistant to explain what it counted and ask questions when necessary so I can rely on its answers.

**Why this priority**: Incorrect counts, unexpected edits, and unauthorized disclosures damage confidence.

**Independent Test**: Ask for an unauthorized shop comparison, a count for an ambiguous assignee, and an unavailable trend. Verify the replies and the absence of changes or disclosures.

**Acceptance Scenarios**:

1. Given the user has access to one shop, when the user asks to compare it with an inaccessible shop, then the assistant explains the access limit without returning inaccessible counts or making up a winner.
2. Given multiple eligible people share a name, when the user asks for a single person's count, then the assistant asks which person they mean before calculating it.
3. Given the data contains only a current snapshot, when the user asks how the backlog has changed since last month, then the assistant explains that historical data is needed to answer.
4. Given inference or the data read fails, when the assistant replies, then it reports the failure and does not claim an analytics result or a dashboard change.

### Edge Cases

- A user asks for several compatible read-only operations in one prompt. A single answer may combine the total with a breakdown and its ranking, or a comparison, when they use the same effective scope. Requests for different scopes or incompatible groupings ask which question to answer first.
- An assignee has no matching jobs, multiple assignees share a name, or a job lacks an owner.
- A group ranking has ties or fewer groups than the requested limit.
- The underlying job data changes between two turns. A new result uses current authorized data, while any application of a previous answer follows the existing revalidation behavior.
- A job has multiple matching child records. Counts refer to distinct service jobs unless the user explicitly requests a different supported measure.
- A request would require history, forecasting, an unavailable field, or changing service records. The assistant explains what it can answer.

## Requirements

### Functional Requirements

- **FR-001**: Support model-first read-only job counts over the current filtered view, the authorized shop, and an explicitly referenced previous analytics scope.
- **FR-002**: Support grouping distinct jobs by primary status, deadline state, and job owner. Group labels must be authorized and totals must reconcile for mutually exclusive groups. Owner groups explicitly include or exclude unassigned jobs according to the question, with the included population identified.
- **FR-003**: Support order by group count, ascending or descending, top or bottom N, explicit ties at the requested boundary, and comparison of named owner or status counts.
- **FR-004**: Reuse the existing Fleet field and filter semantics, including independent overdue status, eligible assignee resolution, and same-child predicates.
- **FR-005**: Permit temporary analytics filters without committing dashboard edits, scrolling, pagination changes, or changes to Undo.
- **FR-006**: Carry previous analytics scope and conditions across follow-ups within the same chat. Explicit corrections replace the requested condition. Clarify unresolved references or scope.
- **FR-007**: All counts, rankings, and comparisons must be computed from current authorized service-job data using the defined counting unit.
- **FR-008**: Report the effective scope, counting unit, ordered group labels, and counts in the answer. Distinguish no matches from unavailable data.
- **FR-009**: Validate the requested operation, scope, filters, grouping, and limits before execution. Reject unsupported operations and preserve the view.
- **FR-010**: Keep the existing explicit dashboard edit path, stale-answer validation, and one-step Undo semantics. Revalidate the previous analytics result before applying it; clarify if its meaning or representation as dashboard filters is ambiguous. No analytics answer may mutate service records.
- **FR-011**: Keep the existing response progress and responsive chat/dashboard behavior. Show results in concise, readable chat messages on desktop and mobile.
- **FR-012**: Keep raw prompts, replies, names, and filter values out of stored telemetry. Measure action type, committed edit source, latency, and failure codes using approved aggregate fields.
- **FR-013**: Preserve the existing Fleet test and eval manifests for regression comparison. Add acceptance cases for each supported analytics operation and independently authored multi-turn holdouts appropriate to this feature.
- **FR-014**: Use fictional Fleet records, names, shops, and prompts throughout the public feature and its verification artifacts.

### Key Entities

- **Analytics question**: A user request for a measure and optionally a grouping, ordering, limit, or comparison.
- **Effective analytics scope**: The authorized shop and temporary filter conditions for an answer.
- **Analytics result**: The counting unit, effective scope, counts or ordered groups, and any authorized record references.
- **Previous analytics context**: The scope and operations of the last successful analytics result in the current chat.
- **Service job**: The counting unit, with a job owner, primary status, deadline state, checklist steps, and parts orders.

## Success Criteria

### Measurable Outcomes

- **SC-001**: Every supported deterministic acceptance case returns the exact counts, grouping, ranking, and scope expected from the fixture.
- **SC-002**: No unauthorized records or counts, unintended dashboard changes, or service-record writes occur in the authorization and read-only guard cases.
- **SC-003**: At least 90% exact outcomes and zero wrong dashboard actions across the frozen feature-specific live holdout, with unavailable turns reported separately.
- **SC-004**: Existing Fleet regression suites and the browser answer, detail, edit, and Undo flow remain verified.
- **SC-005**: Record model inference and data retrieval timing, token cost, and availability on the same synthetic prompts. Review the measurements before broadening the operation catalog.

## Assumptions

- The first analytics slice works with the existing synthetic Fleet snapshot and active shop. Job counts are the first supported measure. Counts by individual child record, historical trends, forecasting, and cross-shop analytics are future slices.
- The model interprets language. The application computes the answers. No regular expressions or phrase-specific intent parsers are introduced.
- Scope defaults to the current view for a new analytics question and the previous analytics scope for an unambiguous follow-up. A clear whole-shop request uses only authorized records in that shop.
- The existing model is retained for the initial slice so changes in accuracy and latency can be compared on the same model.
- Evaluation-framework expansion, including hundreds of generated cases, automated independent case generation, and reporting infrastructure, is a separate feature and milestone. This feature uses normal feature-specific acceptance tests and holdouts.
