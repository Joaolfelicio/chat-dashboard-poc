# Feature specification — Trip details port

**Feature**: `003-dotnet-trip-details`  
**Created**: December 6, 2026  
**Parent milestone**: [Dashboard backend port](../002-dotnet-backend-port/spec.md)

## User scenarios and testing

### User story 1 — Open the same trip through the table and the assistant

Open a trip from its table row, close the detail panel, then open it by number
in the same conversation. The trip data and focus behavior are the same. A trip
can be opened by number even when it is outside the currently applied filters.

### User story 2 — Find a trip without changing the dashboard

Ask to open a trip by departure, arrival, and exact duration, or ask to open
the longest trip in the current view. When exactly one trip qualifies, the
assistant opens it. If there are no matches or several equally valid trips,
the assistant asks for clarification. Closing a trip restores the same page,
sort, and filters. A follow-up can reopen the last trip successfully opened
in that conversation.

## Requirements

- **FR-001** — Return the current trip detail fields and error shape. Unknown or
  invalid IDs receive a not-found response.
- **FR-002** — Propose a single open-trip action for an explicit ID, a unique
  route and exact duration, or a unique longest trip across the whole filtered
  result. Apply explicitly named departure, arrival, or duration to the lookup.
  Preserve other active filters and the committed dashboard.
- **FR-003** — Clarify when the lookup has no matches, is ambiguous, or asks to
  reopen a trip without a previous successful selection in the conversation.
  Do not open a trip from an unresolved request.
- **FR-004** — Establish expected responses on the Rust fixture backend first.
  Run the same cases against the replacement and verify the existing desktop
  and mobile-sized layouts through the normal browser flows.

## Success criteria

- Trip #984 has identical fields through both backends and opens through either
  route in the UI.
- Market to Union in 19 minutes resolves to trip #729 when the other filters
  allow it. Seven minutes produces clarification, and an unmatched exact
  duration opens nothing.
- Opening the longest trip works even when that trip is outside the visible
  page. Opening or closing details preserves the committed dashboard.
- Required PR checks pass. The replacement remains in the fixture-backed port
  until the parent feature clears its cutover gates.

## Assumptions

This milestone uses the shared fixture and the local interpreter. Full model
parity, compound actions with trip lookups, and persisted trip access belong
to the remaining backend port.
