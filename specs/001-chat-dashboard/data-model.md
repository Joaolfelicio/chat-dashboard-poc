# Data Model — Chat-attached dashboards v0.1

## Fixture and dashboard data

| Entity | Fields and rules |
| --- | --- |
| DashboardTemplate | Stable ID `bike-share`, title, supported widgets, filter types, station catalog, and starting view. The v0.1 picker contains this one declared template. |
| Trip | Positive numeric ID, service date, origin and destination station IDs, bike type, timezone-aware departure and arrival timestamps, duration in minutes, and distance in kilometers. Service dates cover April 6 through June 28, 2026 in the fixture's `America/Chicago` timezone. Station IDs and bike type are allowlisted. |
| Station | ID, display name, and downtown membership. The filter, table and station breakdown use departure station. |
| FilterSet | Optional inclusive `dateFrom` and `dateTo`, trimmed text of up to 100 characters, station or downtown group, weekday/weekend, bike type, and minimum duration. Date values are valid calendar dates and the lower date cannot exceed the upper. Text matches station name, bike type label, or trip ID case-insensitively. |
| DashboardQuery | Template ID, complete filter set, duration sort direction or fixture order, and a one-based page. Page size is eight. Filtering happens before aggregates and sorting. Sort ties use ascending trip ID. |
| DashboardResult | Matching trip count, average duration, active stations, weekend share, five chart series, and a table page. Empty results show page one with no rows. Later pages outside the result are invalid. Average duration and weekend share are null for an empty result and display as unavailable. Weekly buckets cover the intersection of the active date window with the fixture. |

## Hosted trip storage

- The `trips` Cosmos DB container partitions by `/datasetId`. Use a stable string document
  `id` for point reads and retain the numeric trip ID for sorting and display. Persist all
  trip fields, including origin and destination names, downtown membership, and normalized
  searchable labels. Keep consistent indexing on all application property paths.
- Push validated filters and stable ordering into parameterized Cosmos DB queries. Add composite
  indexes for duration ascending and descending, each with numeric trip ID ascending for ties.
  Use case-insensitive substring matching over the supported search fields. Stream matching
  projections into Rust to calculate the five widget series, metrics, and eight-row page
  from a single result set. The cloud app reads from Cosmos DB at request time.
- The deployment workflow seeds one immutable dataset version and verifies expected IDs,
  document count, and fixture integrity before rollout. A rerun for the same version must
  accept identical items and surface mismatches. Future fixture revisions use a new
  `datasetId`. The app identity reads trips. The deployment seeder writes them.

## Conversation and action state

- **ChatSession** has a per-tab ID, transcript, draft and optional suggestion-origin flag, a
  pending interaction ID and dashboard revision. The store keys persistence by chat and stores
  the active chat separately. Reload restores the transcript, unsent draft and suggestion origin,
  committed layout, and an open trip drawer within the same tab. Clear in-flight work on
  rehydration and show it as interrupted. Keep the submitted request and its attribution
  available for an explicit retry. Tabs and devices have independent state.
- **DashboardView** holds the template, the committed query, chart style, selected trip, and
  panel/layout state. The last successful data snapshot stays visible while a change is pending.
  Hiding a panel preserves its committed state. Closing trip details explicitly clears the
  selected trip without changing filters, sort, or page.
- **AssistantInterpretation** is one of `actions`, `clarify`, or `unsupported`. An actions
  response is an ordered list of validated operations with no success copy. The application
  derives confirmation from the actions it committed. Provider-specific responses never enter
  the workspace state.
- **Interaction** captures source, originating chat, base dashboard revision, and a unique ID
  when Send or a direct control submits. Work for different chats is independent. Commit only
  if the originating revision still matches. If a newer edit made the response stale, keep
  the newer state and invite the user to retry. A late response from Chat A never updates
  Chat B's visible content or focus. A retry keeps its original chat, interaction ID, source,
  and suggestion origin. Revalidate against the current revision before applying it.
- Apply operations left to right to a tentative view. Applying filters or changing duration
  sort resets the page to one. A subsequent explicit page action can override that reset.
  Resolve the tentative query and any requested trip read before committing. An invalid action,
  failed read, or out-of-range page leaves the entire previous view intact. An existing trip
  can be opened outside the current filtered set.

## Adoption and evaluation

- **AdoptionEvent** uses a random per-tab session ID, interaction UUID, UTC occurrence time,
  `source` (`ui` or `chat`), action kinds, template ID, and optional suggestion-origin flag.
  The browser emits it after an eligible interaction commits. A compound prompt counts as one
  interaction, with distinct action kinds. Exclude no-ops, browsing, initial loads, retries,
  and draft-only suggestion clicks. A temporary telemetry failure does not undo the dashboard
  change. Keep the pending event in tab session storage until acknowledged. After a temporary
  failure, retry at most three times per delivery attempt, then wait for network reconnect or
  tab reload before trying again. Use the same event ID and timestamp on every replay. A permanent
  rejection ends delivery and records a diagnostic without event content. A pending event can
  be lost if the tab session ends before delivery.
- The `adoption` Cosmos DB container partitions by `/pilotId`, with one partition for this
  pilot and interaction UUID as document `id`. Create-only writes and lookup by ID make retries
  idempotent, including across UTC date changes. Reusing an ID with different immutable content
  is a conflict. Index all application properties so the owner can query by occurrence time,
  action kind, source, suggestion flag, or session. Keep prompt text, filter values, transcript,
  names, and provider payloads out of adoption documents. Retain recorded events for the PoC
  without a time-to-live or automatic deletion.
- **EvalCase** includes case ID, synthetic prompt, current dashboard state, expected outcome,
  and criticality. **EvalRun** records runner/fixture version, provider and deployment, timing
  context, per-case pass/fail, unintended operations, usage estimate, and aggregate scores.
  Only synthetic cases are sent during evals.
