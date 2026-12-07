# Implementation plan — Read-only dashboard answers

## Summary

Add the fixture-backed read operations to the assistant interpretation
slice. Use typed question, scope, and operation values to calculate answers
from the existing data and emit the current API response.

## Technical context

- Keep answer parsing and execution under `Features/Assistant/Interpret/ReadOnly`.
  Reuse the shared filter matching used by the dashboard and trip lookup.
- Apply scope to a temporary filter value. Return an answer and optional
  ranked IDs so the UI uses its existing no-change path.
- Resolve ranked ordinal follow-ups against the context already sent by React.
- Use the Rust endpoints, fixture, and browser suite as the reference. This
  milestone adds no hosted model or Azure resources.

## Constitution check

Questions and comparisons read synthetic data. The source dashboard and
conversation boundaries remain intact. The API uses the existing route and
contract, and the port has its own required tests.

## Order of work

1. Run expected count, ranking, comparison, and scope behavior on Rust.
2. Add the C# interpreter and fixture-backed results.
3. Compare responses and verify that answering and opening ranked trips do
   not refresh or change the visible dashboard in Chromium and WebKit.
