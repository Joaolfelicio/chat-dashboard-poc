# Implementation plan — Dashboard chat actions

## Summary

Complete the fixture-backed dashboard mutation workflow in the C#
assistant interpretation slice. Keep actions typed across the API and
reuse React's existing apply and rollback path.

## Technical context

- Put the dashboard command logic under `Features/Assistant/Interpret/DashboardActions`.
- Reuse the existing typed filter criteria for dates, station roles, day groups,
  and bike types. Add the editing commands for literal search, minimum
  duration, and explicit clears.
- Parse ordered clauses before returning any actions. Validate filter and
  paging changes against a tentative query. React commits the resulting view
  through its existing dashboard reads.
- Verify with the shared Rust and C# API run and Chromium and WebKit against the
  synthetic fixture. Keep the Azure pilot on its released Rust image.

## Constitution check

The assistant validates before proposing mutations. The conversation retains
its own dashboard, both control surfaces use the same query, and literal
HTTP `QUERY` is preserved.

## Order of work

1. Record and run Rust reference outcomes for typed filter patches, compound
   sort/paging, chart switches, quoted search, and clarification.
2. Implement the isolated C# action planner and use the same expectations
   against it.
3. Verify the existing browser flow and the required CI gate.
