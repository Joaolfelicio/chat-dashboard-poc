# Data Model — Chat-attached dashboards v0.1

Field names below are canonical for task citations. [OpenAPI](contracts/openapi.yaml)
defines the JSON wire shapes. The browser models and Cosmos documents are internal.

## Fixture and dashboard data

| Entity | Fields and rules |
| --- | --- |
| DashboardTemplate | `DashboardTemplate.id` is the stable string `bike-share`. `DashboardTemplate.title` is the display label. `DashboardTemplate.widgets`, `DashboardTemplate.filterTypes`, and `DashboardTemplate.stations` are the allowed widget and filter lists and station catalog. `DashboardTemplate.startingView` is the default view. The picker contains one template. |
| Trip | `Trip.id` is a positive numeric ID. `Trip.serviceDate` is an ISO calendar date from April 6 through June 28, 2026 in `America/Chicago`. `Trip.originStationId` and `Trip.destinationStationId` are allowlisted station IDs. `Trip.bikeType` is an allowlisted bike type. `Trip.departureTime` and `Trip.arrivalTime` are timezone-aware timestamps. `Trip.durationMinutes` is a positive integer. `Trip.distanceKm` is a nonnegative number. |
| Station | `Station.id` is the stable station code. `Station.name` is the display label. `Station.downtown` is a boolean. The table displays both stations. The station breakdown groups matching trips by departure station. |
| FilterSet | All filters are optional. `FilterSet.dateFrom` and `FilterSet.dateTo` are inclusive calendar dates, with the lower date at or before the upper date. `FilterSet.text` is trimmed and limited to 100 characters and matches station name, bike type label, or trip ID case-insensitively. `FilterSet.station` selects a departure station or the downtown group. `FilterSet.destinationStation` selects one arrival station. If both are set, a trip must match both. `FilterSet.dayType` is weekday or weekend. `FilterSet.dayOfWeek` selects one named day from Monday to Sunday and intersects with the other filters. `FilterSet.bikeType` is an allowlisted bike type. `FilterSet.minDurationMinutes` is a nonnegative integer. Omitted or null values are inactive in a complete query. In a patch, omission preserves the value and null clears it. |
| DashboardQuery | `DashboardQuery.templateId` is the template ID. `DashboardQuery.filters` is the complete filter set. `DashboardQuery.sort` is fixture order or duration ascending or descending. `DashboardQuery.page` is a one-based integer. Apply filters before aggregation and sorting. Resolve duration ties by ascending numeric trip ID. |
| DashboardResult | `DashboardResult.matchingTrips` and `DashboardResult.activeStations` are nonnegative counts. `DashboardResult.averageDurationMinutes` is a nonnegative number or null. `DashboardResult.weekendShare` is a number from zero to one or null. Empty results use null for both averages and shares and display them as unavailable. `DashboardResult.charts` has five series with nonnegative bucket counts. Weekly buckets cover the intersection of the active date window with the fixture. `DashboardResult.table` holds the one-based page, page count, and up to eight rows with a fixed page size of eight. Empty results use page one with no rows. Reject pages outside the result. |

## Hosted trip storage

- The `trips` container partitions by `HostedTripDocument.datasetId`, the string identifying
  an immutable dataset version. `HostedTripDocument.id` is the stable string document ID used
  together with the partition key for point reads. `HostedTripDocument.tripId` is the
  positive numeric `Trip.id` used for ordering and display.
- Persist all remaining trip fields, plus the string fields `HostedTripDocument.originStationName`
  and `HostedTripDocument.destinationStationName`, the boolean `HostedTripDocument.originDowntown`,
  the string `HostedTripDocument.dayType` for the service date, and
  `HostedTripDocument.searchLabels` for the normalized departure station, bike type, and
  trip ID labels. The string document ID is the decimal trip ID.
  Index all application property paths consistently.
- Push validated filters and stable ordering into parameterized Cosmos DB queries. Add composite
  indexes for duration ascending and descending, each with numeric trip ID ascending for ties.
  Use case-insensitive substring matching over the supported search fields. Stream matching
  projections into Rust to calculate the five widget series, metrics, and eight-row page
  from a single result set. The hosted app reads from Cosmos DB at request time.
- The deployment workflow seeds one immutable dataset version and verifies expected IDs,
  document count, and fixture integrity before rollout. A rerun for the same version accepts
  identical items and surfaces mismatches. Fixture revisions use a new dataset ID.
  The app identity reads trips. The deployment seeder writes them.

## Conversation and action state

| Entity | Fields and rules |
| --- | --- |
| ChatSession | `ChatSession.id` identifies a chat within its tab. `ChatSession.transcript` is its ordered message history. `ChatSession.draft` is the unsent text. `ChatSession.fromSuggestion` is an optional boolean for the draft's origin. `ChatSession.pendingInteractionId` is the UUID of pending work, when present. `ChatSession.dashboardRevision` is the nonnegative revision used for commit checks. |
| DashboardView | `DashboardView.templateId` identifies the attached template. `DashboardView.query` holds the committed query. `DashboardView.trendMode` is line or bar. `DashboardView.selectedTripId` is a positive trip ID or null. `DashboardView.layout` holds the panel and layout selection. `DashboardView.snapshot` holds the last successful dashboard result, when available. |
| AssistantInterpretation | `AssistantInterpretation.outcome` is actions, clarify, or unsupported. `AssistantInterpretation.actions` is present for the actions outcome and holds one to six ordered validated operations. `AssistantInterpretation.message` is nonempty feedback for clarify or unsupported. The app derives success copy from committed actions. Provider responses stay out of workspace state. |
| Interaction | `Interaction.id` is the UUID assigned at Send or a direct submission. `Interaction.chatId` identifies the originating chat. `Interaction.source` is ui or chat. `Interaction.baseRevision` is the dashboard revision used for the commit check. `Interaction.fromSuggestion` is an optional boolean for chat only. `Interaction.submittedRequest` is the input kept for explicit retry within the same tab. |

- Store state per chat and keep the active chat separately. Reload restores the transcript,
  unsent draft and suggestion origin, committed layout, and open trip details. Clear in-flight
  work on reload, mark the submission as interrupted, and keep it available for explicit retry.
  Tabs and devices have independent state.
- Hiding a panel preserves the view. Closing trip details clears the selected trip while
  preserving filters, sort and page. Keep the last successful snapshot visible during pending work.
- Commit only when the originating chat's current revision matches the request's base revision.
  A stale response leaves the newer view in place and invites retry. A late response only updates
  its originating chat. A retry retains its chat, interaction ID, source, and suggestion origin.
  Revalidate against the current revision before applying it.
- Apply operations left to right to a tentative view. Applying filters or changing duration
  sort resets the page to one. A subsequent explicit page action can override that reset.
  Resolve the tentative query and any requested trip read before committing. An invalid action,
  failed read, or out-of-range page leaves the entire previous view intact. An existing trip
  can be opened outside the current filtered set.

## Adoption and evaluation

| Entity | Fields and rules |
| --- | --- |
| AdoptionEvent | `AdoptionEvent.sessionId` is a random per-tab UUID. `AdoptionEvent.interactionId` is the original interaction UUID. `AdoptionEvent.occurredAt` is the first successful commit time in UTC. `AdoptionEvent.templateId` is the bike-share template ID. `AdoptionEvent.source` is ui or chat. `AdoptionEvent.actionKinds` is a list of one to six distinct allowed action kinds. `AdoptionEvent.fromSuggestion` is an optional boolean for chat only. |
| HostedAdoptionDocument | `HostedAdoptionDocument.pilotId` is the string partition key for this pilot. `HostedAdoptionDocument.id` equals the adoption event's interaction UUID. Persist the event fields with these storage keys. Store `occurredAt` as UTC with nine fractional digits so string range queries preserve chronological order. |
| EvalCase | `EvalCase.id` is a stable case identifier. `EvalCase.prompt` is synthetic input. `EvalCase.dashboard` is the current dashboard context or null. `EvalCase.expected` is the normalized expected outcome. `EvalCase.critical` is a boolean. |
| EvalRun | `EvalRun.runnerVersion` and `EvalRun.fixtureVersion` identify the runner and fixture. `EvalRun.provider` and `EvalRun.deployment` identify the candidate. `EvalRun.timingContext` captures warm and cold conditions. `EvalRun.caseResults` records per-case pass or fail. `EvalRun.unintendedOperations`, `EvalRun.usageEstimate`, and `EvalRun.aggregateScores` capture unintended outcomes, usage and estimated cost, and summary scores. Only synthetic cases are sent during evals. |

- Emit one adoption event at the first successful commit of an eligible interaction, including
  a successful retry after a failed or interrupted attempt. The retry uses the original ID and
  source attribution. A compound prompt counts as one interaction. No-ops, browsing, initial
  loads, failed attempts, refreshes, and draft-only clicks produce no success event. A duplicate
  completion or replay leaves the count unchanged.
- A temporary telemetry failure leaves the dashboard change applied. Keep the pending event
  in tab session storage until acknowledged. After failure, retry at most three times per
  delivery attempt, then wait for reconnect or reload. Preserve the immutable ID and timestamp
  on every replay. A permanent rejection ends delivery and records a diagnostic without event
  content. A pending event can be lost if the tab session ends before delivery.
- Use create-only writes and lookup by document ID and pilot partition. Reusing an ID with
  different immutable content is a conflict. Index all event properties. Exclude prompt text,
  filter values, transcripts, names, and provider payloads. Keep recorded events for the PoC
  without a TTL or automatic deletion.
- In the chosen report window, calculate chat interaction share as chat events divided by all
  eligible committed events. An active session is a distinct session ID with at least one
  eligible event in the window. Chat session share is active sessions with a chat event divided
  by all active sessions. Display an unavailable rate when its denominator is zero.
