# Feature specification — Dashboard backend port

**Feature**: `002-dotnet-backend-port`  
**Created**: December 6, 2026  
**Scope confirmed**: Compare a working first slice against the live pilot's backend before estimating and undertaking the rest of the port.

## User scenarios and testing

### User story 1 — Narrow the dashboard in conversation (P1)

Attach Bike-share trips, say “Show June trips from Union,” then say “electric
bike.” Both steps should behave the same through the replacement and reference
backends using the same fixture.

**Acceptance scenarios**

1. Attach the dashboard and see 996 trips, the summaries, charts, and first page.
2. The first prompt sets the June 1–30 date range and Union departure, returning 60
   trips. The second applies only E-bike, preserving both existing filters and
   narrowing the same view to 24 trips.
3. Use the dashboard controls to change the departure, date, or bike filters and
   get the same results as an equivalent chat request in this slice.
4. Ask for an unknown departure or a mixed request outside the first slice.
   The assistant asks for clarification and leaves the applied dashboard unchanged.

### User story 2 — Replace the backend after parity (P2)

Use the existing chat, dashboard, details, read-only answers, and adoption
workflows after the backend changes. The initial slice supplies evidence for
estimating this work. Pilot cutover follows full contract, eval, and release
verification.

## Requirements

- **FR-001** — Use the existing browser surface, API contract, and 996-trip fixture
  as the reference. Preserve literal `QUERY`, partial filter patches, and page reset
  when an applied filter changes.
- **FR-002** — Compare full query responses through both backends, including metrics,
  buckets, rows, and projected table pages. Check exact interpretation outcomes
  separately from the resulting applied view.
- **FR-003** — Verify the agreed demo in the existing React UI and confirm an
  unsupported request leaves the previous view intact.
- **FR-004** — Before cutover, verify trip details, read-only answers, all assistant
  actions and safeguards, adoption data, Cosmos paging, managed identity access,
  and the hosted benchmark against the shipped service.
- **FR-005** — Keep the current production revision available until the replacement
  clears the release gate. Use the existing staged rollout and rollback procedure.

## Success criteria

- Both implementations return the same tested dashboards, exact typed patches,
  and correct counts of 996, 60, and 24 for the agreed workflow.
- The existing browser UI runs the workflow on desktop and mobile-sized views
  against the replacement service.
- The first slice produces a list and estimate of the work required for cutover.
- The complete replacement passes the existing regression and release gates,
  including the 4-second warm p95 ceiling, before it receives pilot traffic.

## Assumptions

The first slice is fixture-backed and uses a deterministic local interpreter.
Live Decision, Cosmos DB, adoption persistence, trip-detail endpoints, and
production authorization are part of the subsequent port. See the
[existing application spec](../001-chat-dashboard/spec.md) for full behavior.
