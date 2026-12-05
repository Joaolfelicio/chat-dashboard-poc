# Quickstart — Validate chat-attached dashboards v0.1

These commands describe the planned implementation. At the planning stage, the spec,
data model, and contracts are available. App and test commands become runnable in the
implementation milestone.

## Local run with the stub

Use Node 26 LTS, npm, stable Rust, and the project's locked dependencies. Install
Playwright Chromium and WebKit using the documented repository setup. Run the frontend
build and have Axum serve it on one local origin.

```sh
npm --prefix frontend ci
npm --prefix frontend run build
ASSISTANT_PROVIDER=stub cargo run --manifest-path backend/Cargo.toml
```

Open the URL printed by the service. Validate the core API independently:

```sh
curl --fail-with-body -X QUERY http://127.0.0.1:8080/api/dashboard \
  -H 'Content-Type: application/json' \
  -d '{"templateId":"bike-share","filters":{},"sort":"fixture","page":1}'
```

Expect a response with 996 matching trips and eight table rows on page one. A request
to the same path with POST should return 405.

## Browser demo

1. Open **New chat**, then **Dashboards**. Close the picker and confirm it has not
   attached anything. Reopen the picker and choose **Bike-share trips**. Check the four
   summary cards, five charts, and trip table. Inspect the real QUERY in the network log.
2. Choose the **Weekend rides** pill, edit the draft, and send it. Expect 62 June
   weekend trips from downtown stations. Repeat from clean filters using the direct
   controls and check that the results match. Remove **Weekends** and expect 186
   June downtown trips and page one. Apply June 1–14 and text **Central** and expect 26.
3. Restore the 62-trip view. Ask for duration descending and page two. Expect trip
   #698 first. Switch the chart preset to bars and check the matching total is unchanged.
   Repeat using the duration sort, page-number control, and chart toggle in the dashboard.
4. Open trip #984 from the table on the sorted first page. Close the drawer, then
   send the **Open trip #984** pill from that page. Both paths show a 70-minute
   classic ride from Market to Union. Unknown trip IDs and ambiguous requests preserve
   the prior view and give feedback.
5. Open Chat B, then return to Chat A and check the prior dashboard and transcript.
   In Playwright, delay one response while switching chats and check that it can only
   update its originating chat.
6. Check split and expanded views at representative 14-inch, 16-inch, and desktop
   window widths. Use a real iPhone in Safari to move from chat to dashboard and trip
   details and back. Verify Send works with the keyboard open. Check that focus moves to the detail heading on open and returns to the opener or trip
   table heading on close. Check empty results and invalid-date and out-of-range states.
7. Start with one dashboard state and execute the same filter once per source, resetting
   the view between runs. Check the report for one UI event and one chat event for that
   filter. Exercise a failed update followed by a successful retry and verify that the
   first commit counts once under the original interaction ID. Replay the event and
   confirm the count stays the same. Check both chat share rates against the events in
   the selected report window.

Use the planned local checks and the matching PR CI jobs to reproduce the flow:

```sh
cargo test --manifest-path backend/Cargo.toml
npm --prefix frontend run test
npm --prefix e2e ci
npm --prefix e2e exec -- playwright install chromium webkit
npm --prefix e2e run test
```

The Playwright job starts the local app with the stub. Save browser traces for
failing flows.

## Local adoption report

With the stub app still running, inspect its in-memory counts and rates:

```sh
curl --fail-with-body -sS http://127.0.0.1:8080/api/analytics/report
curl --fail-with-body -sS --get http://127.0.0.1:8080/api/analytics/report \
  --data-urlencode "from=2026-12-04T00:00:00Z" \
  --data-urlencode "to=2026-12-05T00:00:00Z"
```

The optional timestamps define an inclusive start and exclusive end. The report
counts committed interactions by source and action. Chat interaction share uses
all eligible actions as its denominator. Chat session share uses distinct tab IDs
with at least one eligible action in the window. Empty rates are null. The local
stub clears the in-memory report on server restart.

## Model and pilot validation

After reviewing the evaluation-month estimate and candidate access, configure scoped
Foundry inference for the dedicated OIDC-federated eval identity. Dispatch the on-demand
workflow with the same frozen labels for Microsoft-Decision-1.1 and the compact Foundry
baseline. Save candidate versions, correctness, invalid or unintended actions,
clarification behavior, timing, and cost. Require at least 90% overall and every
critical case passing.

For browser timing, start the built app on loopback with the synthetic fixture and
one live adapter at a time. Authenticate the local Rust process through the project
owner's scoped Entra credentials. Keep tokens out of the browser and reports. Use the same
flows, browser, and representative network for both candidates. Record the warm-up,
sample count, separate cold run, and p50 and p95 from Send to the committed view.
Break out model, data-fetch, and rendering timings. Check the 2.5-second warm p95
target and 4-second ceiling before reviewing a candidate for deployment.

After the one-time Azure OIDC bootstrap and a total cost estimate within US$10/month,
dispatch the pilot deployment from `main`. Bicep provisions the app and the Cosmos DB database
and containers. The pipeline verifies the versioned trip seed before rollout. Check readiness,
access as the owner, denial both signed out and as a different signed-in account,
and authenticated QUERY through the real Azure hostname. Before promotion, repeat the
browser timing through the candidate revision as the owner with hosted Cosmos DB.
Confirm the expected fixture result via the browser and record the
response using both `curl --http1.1` and `curl --http2`. Check the adoption report using
the owner-only reporting path. Verify that registry pull, Cosmos DB queries and writes,
and any Azure-hosted model calls succeed through their assigned managed identities.
Check that the runtime identity cannot write trip data and that the smoke identity
cannot call the assistant or adoption endpoints. Query at least one persisted trip detail property and one
adoption property beyond the document ID and partition key. Repeat the workflow, verify that
all 996 trips remain queryable, and confirm adoption events are retained without duplicates. Exercise a failing candidate
smoke and confirm the previous revision and its dataset keep serving. Exercise a failed
post-promotion smoke and confirm traffic is restored with adoption events intact.
