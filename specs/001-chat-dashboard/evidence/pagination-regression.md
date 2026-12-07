# Numbered pagination and product regression

When the filters stay the same, page and sort changes request the table
projection using the existing literal `QUERY /api/dashboard` endpoint.
The browser reuses the committed totals, charts, and page count. Filter
changes get a fresh dashboard response. Compound chat actions validate
intermediate page requests before committing any changes.

On Azure the table projection sends a parameterized `OFFSET ... LIMIT 8`
query to the versioned trip partition. It uses the same filter predicates
and stable order as the full dashboard query. A requested page past the
last matching row returns the existing invalid-page error. Page one may
return an empty row array. There is no separate count lookup for a page
change.

Cosmos can still do work to skip rows for a high offset. The bound is on
trip rows returned to the app. Numbered jumps remain available.
[Cosmos OFFSET LIMIT reference](https://learn.microsoft.com/en-us/cosmos-db/query/offset-limit)

## Verification

- The Cosmos HTTP double verifies the bound SQL and counts transferred trip
  records. Page 125 goes from 996 records on the full read to four on the
  table read. All 125 pages concatenated contain trips 1–996 in order.
- The API matrix covers all three orders, exact and partial last pages,
  directed station pairs, weekday and named-day filters, date ranges, bike
  types, minimum duration, literal search, empty results, and invalid pages.
- The browser suite exercises user-visible page boundaries, filter and sort
  transitions, stable chart totals, a failed page and retry, invalid compound
  actions, trip details opened from a row and chat, read-only counts, and chat
  isolation. A blind tester wrote scenarios before seeing the implementation.
  Browser regressions use supported equivalent wording where needed.
- Azure smoke checks page 125 through both projections on the same revision
  and records one HTTP response-time sample per projection. These samples
  include network and API time and serve as a release check.

## Product regression eval

The 32-case suite holds exact expected assistant actions and outcomes across
numbered and relative paging, changes in conversational scope, chart
changes, named-day and station filters, route and duration lookup, reopening
details, read-only counts and comparisons, and opening a ranked trip. It
also covers guardrails for negation, ambiguous requests, unsupported
metrics, and nonexistent pages or trips.

In the deterministic PR run, all 32 cases passed, including all 20 critical
cases. The 36 earlier baseline cases still run in the same gate. The product
suite checks typed interpretation and validation. Browser and API tests
separately check actual data results and committed UI state.

The live Decision 1.1 run also passed all 32 cases, including all 20
critical cases, with zero unintended operations. 22 cases reported model
token usage. The remaining cases exercised local rules.
