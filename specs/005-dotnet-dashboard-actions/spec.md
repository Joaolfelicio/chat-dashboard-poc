# Feature specification — Dashboard chat actions port

**Feature**: `005-dotnet-dashboard-actions`  
**Created**: December 6, 2026  
**Parent milestone**: [Dashboard backend port](../002-dotnet-backend-port/spec.md)

## User scenarios and testing

### User story 1 — Change the dashboard from chat

Ask to change the date range, departure, arrival, weekday or weekend
group, named day, bike type, text search, or minimum duration. An edited
filter keeps the other filters. Clearing a named filter clears only that
filter. Chart switches, duration sort, and numbered or relative page
commands use the same dashboard state as the direct controls.

### User story 2 — Apply an ordered dashboard command

From an attached bike-share dashboard, ask for June weekend rides from
downtown stations, sort descending by duration, and go to page two.
The app applies the actions in order. If any part of a request is
ambiguous, the assistant asks for clarification and the displayed view
keeps its last valid state.

## Requirements

- **FR-001** — Preserve the wire shapes for filter patches, clears, chart
  modes, sort orders, and page numbers. Explicit null clears a filter.
- **FR-002** — Validate each ordered action against the tentative query
  built by earlier actions. Changing a filter or sort resets the page
  before applying a later relative page.
- **FR-003** — Ask for clarification on ambiguous criteria or invalid
  page or date requests. A quoted text search remains literal, including
  any language that resembles a command.
- **FR-004** — Run the interpretation expectations against the Rust fixture
  backend first, then use the same cases to verify the C# backend. Run
  the result through the existing desktop and mobile-sized browser flows.

## Success criteria

- The June downtown weekends flow displays 62 trips. With descending duration
  and page two, the first row is trip #698 and the summaries still reflect all
  62 trips.
- Follow-up filters preserve the untouched criteria. Clearing weekends
  returns 186 trips and resets pagination.
- Chart switches use the existing rendering path. A compound command with an
  unresolved filter results in zero dashboard queries and no committed changes.
- Required PR checks pass with the new C# and Rust comparisons.

## Assumptions

This milestone covers local dashboard commands and the supplied examples.
Trip-opening and read-only questions retain their own paths. Live Decision
selection and model eval parity belong to later port work.
