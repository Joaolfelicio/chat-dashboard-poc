# Feature specification — Read-only dashboard answers port

**Feature**: `004-dotnet-read-only-answers`  
**Created**: December 6, 2026  
**Parent milestone**: [Dashboard backend port](../002-dotnet-backend-port/spec.md)

## User scenarios and testing

### User story 1 — Ask a question about the dashboard

With a dashboard attached, ask for a trip count, the longest trips, or a
comparison of two departure stations or weekdays and weekends. The reply
explains which filters it used. The visible dashboard retains its filters,
sort, page, charts, and rows.

### User story 2 — Ask about other results or open a ranked trip

Named criteria can use a separate read, and an explicit request for all trips
starts with the full dataset. When the question explicitly asks for the current
view and conflicts with its filters, the assistant asks which scope to use.
A follow-up such as “Open the second one” refers to the ordered list in that
conversation's preceding ranked answer.

## Requirements

- **FR-001** — The API returns the current answer shape and supports trip counts,
  up to eight ranked trips, departure comparisons, and weekday/weekend comparisons.
  Ranked results sort by duration descending, then trip ID ascending.
- **FR-002** — Active filters are the default. Explicit criteria override the
  corresponding filters only in a separate read. Explicit full-dataset scope
  starts without the active filters. Conflicting constraints, unresolved
  metrics, and mixed read/write prompts leave the dashboard in place.
- **FR-003** — The answer states its effective scope. An empty ranking omits
  ranked trip IDs. A ranked-trip reference opens a trip only when it can be
  resolved from the supplied conversation context.
- **FR-004** — Run shared acceptance expectations against Rust first. Verify
  the same wire results through C# and the current browser UI.

## Success criteria

- June weekday versus weekend answers report 256 and 132 trips respectively.
  Market versus Union on June Saturdays reports 9 versus 12.
- Market Monday rankings return #70, #69, and #522 in that order. “Open the
  second one” opens #69 and the browser sends no dashboard query for the answer
  or the detail action.
- Asking about Market-to-Union trips in June returns 14 even when the visible
  dashboard shows April Union departures. The visible date, departure and page
  remain in place.
- The same contract and browser assertions pass in required CI.

## Assumptions

The first implementation covers fixture-backed counts, rankings, and comparisons
through the local interpreter. The live Decision integration and Cosmos-backed
read performance are subsequent port milestones.
