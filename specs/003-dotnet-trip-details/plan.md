# Implementation plan — Trip details port

## Summary

Port the read-only trip detail endpoint and the assistant's trip-opening
workflow. Compare it against the same synthetic fixtures and browser flows
used by the Rust reference.

## Technical context

- Add a Minimal APIs endpoint slice under `Features/Trips/GetDetails`.
- Keep interpretation and lookup behavior under
  `Features/Assistant/Interpret`. Reuse the filter matching rules used by the
  dashboard query, and resolve lookup criteria without applying a filter patch
  to the dashboard.
- Store the fixture's detail fields in the existing in-memory data model. Use the
  existing UI, wire contract, CI job, and browser test configuration.

## Constitution check

Access to trip details remains read-only. The conversation retains its own
dashboard and last-opened trip. The port uses synthetic data and follows the
parent spec's compatibility and release gates.

## Order of work

1. Run new HTTP and interpretation assertions against Rust before implementing
   them in C#.
2. Port point reads by ID and the assistant's exact trip lookup, filtered
   longest trip, and reopen flows. Leave the UI's transactional apply path in use.
3. Verify the drawer, focus, and preserved dashboard on desktop Chromium and
   mobile-sized WebKit. Wait for required PR CI before merging.
