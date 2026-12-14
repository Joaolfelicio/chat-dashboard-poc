# Fleet maintenance verification

These are run steps for the implementation milestone. The base repository can run the existing suites now. Fleet fixtures, cases, and the calibration command for MLflow are deliverables to add during implementation.

## Local setup

Follow the [existing quickstart](../001-chat-dashboard/quickstart.md) for prerequisites and fixture-backed startup. From the repo root, build the existing frontend and run the C# API in its default local mode:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
dotnet run --project backend-dotnet --no-launch-profile -- --urls http://127.0.0.1:18102
```

Use the owner fixture profile for the walkthrough. Run the authorization cases with the restricted and broader profiles through the test host. The pilot release derives access from the authenticated subject, so never accept a caller-selected fixture identity in Azure.

## Walkthrough

1. Attach Fleet maintenance to a new chat and open Bike-share trips in another. Switch back and confirm the two views preserve their own state.
2. Open the status cards and My priorities. Confirm the highest-ranked job is due first and a blocked overdue job has the correct badge and card count. Use the Overdue filter to find it.
3. Find a job with two actionable items. Expect one row for that job and both actions in its slideout. Try the Waiting on me suggestion and confirm it fills the prompt before sending.
4. With no Morgan on page one, open the Assignee picker and find Morgan Lee. Clear it and ask “Show items assigned to Morgan.” Expect a clarification if several permitted Morgans match and the previous view to stay.
5. Ask for all names starting with Morgan, and then all names containing Morgan. The second includes a permitted surname match that the first omits. Verify each group acts over all matches even when the picker option list is paged. A restricted shop's Morgan appears in neither result.
6. Sort through chat and the UI, page through results, then open a job. The same filter and sort produce the same rows regardless of input source. Browser back or drawer close preserves the queue, and a delayed reply cannot change another chat.

## Test and release commands

Run the existing suite entry points, extended with the new feature cases:

```sh
dotnet run --project backend-dotnet-tests
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix e2e exec -- playwright test --config e2e/port.config.ts
```

For MLflow, the expected runner is a thin Python entry point under `e2e/maintenance-eval/`. Use an isolated Python environment with pinned dependencies, a local disposable tracking directory, and a local test URL. Run the same synthetic dataset against the stub for CI and against live model-backed interpretation only when explicitly dispatched. Document the runnable command once the harness and lockfile are added.

Merge deploys directly to the owner-only PoC through the existing pipeline, which provisions and seeds the synthetic Cosmos container. After deployment, verify fixture counts and authorization, literal QUERY through HTTP/2, detail retrieval, and a read-only chat reply without raw text leakage. Run a budgeted live model replay and attach the reviewed results. Confirm the old Bike-share routes and data remain available.

## Local fixture baseline

Before Fleet implementation, the C# Decision, structured assistant, SSE, adoption, Cosmos, and pilot access checks passed. All 10 frontend tests and the production frontend build passed. A local desktop Chrome and C# contract run passed 15 existing tests. That run excluded the Rust parity test because the Rust server was unavailable locally and left the mobile-only test to WebKit CI.
