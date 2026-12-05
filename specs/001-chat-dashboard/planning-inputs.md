# v0.1 planning inputs

These decisions feed `$speckit-plan`. The feature spec remains the source for acceptance criteria.

## Azure delivery

- Define application resources as Bicep in the repo. The GitHub Actions deployment workflow must
  provision or update them, seed and verify the versioned trip data in Cosmos DB for NoSQL,
  deploy the app, and run a smoke test against its Azure URL.
- Require managed identity for Azure service-to-service authentication. Use separate scoped
  identities for registry pulls, app runtime, CI deployment and seeding, and CI smoke checks.
  GitHub-hosted jobs use OIDC federation to dedicated user-assigned managed identities.
  The first federation and role grants need a one-time authorized bootstrap. Give deployment
  only the scope needed to create or update pilot resources, including the resource group
  if the workflow creates it.
- Run validation and tests on pull requests with the local stub. Use a dedicated pilot deployment
  workflow or environment for Azure resources and real-model runs. Confirm region, quota, and costs
  before provisioning. A second deployment should be safe to run against the same environment.
- The deploy smoke test must send an actual HTTP `QUERY /api/dashboard` through Azure ingress and
  check the returned data from the hosted database. A local Rust test cannot verify
  ingress or database compatibility.

## Tests and CI

| Layer | What it should prove |
| --- | --- |
| Unit tests | Filter boundaries, sort and page math, action validation, and attribution rules. |
| Integration and contract tests | The React and Rust action and dashboard contracts agree. The real local API returns the expected fixture data. Invalid, ambiguous, or failed changes preserve state. |
| Playwright | The demo works with a deterministic stub in wide and narrow views. Cover chat and manual filters, trip details, late responses after chat switching, and keyboard navigation. Run Chromium and a WebKit mobile project. |
| Device and accessibility checks | Run the primary flow on an iPhone in Safari, including the software keyboard. Add a basic automated accessibility scan and verify focus when the drawer opens and closes. |
| Deployment smoke | The hosted app accepts `QUERY`, known filters and a non-key query return persisted data, and trips and adoption records survive redeployment. |
| Model evals | Run labeled cases against live candidates on demand and before pilot selection. Keep this run separate from PR gates that must be repeatable without model credentials. |

## Hosted persistence

- The hosted pilot persists trip data and adoption events in separate containers in one queryable
  Azure database. Cosmos DB for NoSQL is the planned choice. The Rust API queries the database
  through its managed identity, with an allowlisted dashboard filter contract.
- Keep the versioned fixture for local development and PR checks, and validate parity against
  Cosmos DB in the pilot. Chat transcripts and per-chat view state stay in the browser tab.

## Adoption instrumentation

- Record one event for each committed, user-initiated dashboard interaction. Attribute it to
  `ui` or `chat`, with an optional suggestion-prompt flag for chat. Store the action kinds,
  dashboard template, a pseudonymous session identifier, and the event time. Use an interaction ID
  to deduplicate retries. A multi-action prompt counts as one interaction with multiple action kinds.
- Emit the success event on the first successful commit, including on retry with its original
  interaction ID. A replay does not add a count. Track failures separately for diagnosis.
  Initial loads, draft-only pill clicks, and follow-up data refreshes do not count as adoption.
- Report successful interactions by source and action, the chat share of eligible interactions,
  and the share of active pilot sessions that use chat for a dashboard action. Count a session
  as active when it has at least one eligible event in the report window. Draft and send
  counts for starter pills can be separate signals. Exclude raw prompts and filter values from
  these events and verify that the logging sink respects the pilot cost target.

## Model selection and evals

- Prefer a native typed decision model that is fast and inexpensive. Start with
  `Microsoft-Decision-1.1` in Foundry for bounded choices such as sort direction and chart type.
  Also test exact arguments, date ranges, free-text filters, and compound instructions.
- Compare with a compact Foundry structured-output model under the same Rust action contract.
  Verify Microsoft Entra authentication, regional availability, quota, pricing, and data handling
  before making live calls. Keep a single selected model in the pilot.
- Start with roughly 25–40 synthetic cases that record a prompt, relevant dashboard state, and the
  expected normalized action, clarification, or no-change result. Include the demo, paraphrases,
  compound requests, valid boundary values, invalid IDs, and ambiguous cases. Score behavior and
  exact argument values with deterministic checks. Preserve the fixture and report format in Git.
  Mark the core demo's filter, ordered sort and page, chart mode, and trip lookup cases critical,
  plus ambiguous or invalid requests that must leave state intact. Freeze labels and candidate
  settings before the release run. Count errors and timeouts as failures. Require 90% overall
  and all critical cases passing.
- Measure correctness, unintended state changes, end-to-end median and p95 latency, and estimated
  cost per successful interaction. Report model request latency separately from data fetch and
  browser rendering. Distinguish a warm run from a cold start. Repeat important cases to see if
  results are stable. Treat the initial p95 as directional from a small sample.
- Prefer the typed candidate if it meets the correctness, clarification, latency, and budget targets.
  Use the compact comparison to understand any tradeoffs if the typed candidate falls short.
