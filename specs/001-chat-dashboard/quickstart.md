# Quickstart — Validate chat-attached dashboards v0.1

Run the local demo and automated checks from the repository root. The hosted model
and Azure procedures below describe later milestones.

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

Use the local checks and the matching PR CI job to reproduce the flow:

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

### Offline verification

```sh
ASSISTANT_PROVIDER=stub cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- --require-pass
```

The runner emits per-case and aggregate JSON. The 36 frozen cases grade the
ordered operations and exact arguments. Clarification and unsupported outcomes
are graded by kind. An expected rejection needs the exact operations and a
failed fixture read. It leaves the view unchanged. Timeout and provider failures
stay in the denominator. The stub result verifies the scorer and shared contract.

### Decision-only holdout

Use the [Decision holdout](evidence/decision-holdout.md) to check fresh wording,
follow-ups, and instructions that should preserve the dashboard. Set the
Decision provider and Entra variables described below, confirm the deployment
quota and budget, and cap the process at 37 requests.

```sh
ASSISTANT_PROVIDER=decision FOUNDRY_MAX_REQUESTS=37 \
  cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- \
  --decision-holdout > /tmp/decision-holdout-report.json
```

The report includes one first request, two warm-ups, and 34 scored cases.
Add `--require-pass` to enforce the correctness gate. The normal stub CI
command continues to use the v0.1 fixture.

### Foundry preflight

Use an authorized Azure subscription and review the [evaluation record](evidence/model-eval.md)
before any paid operation. Confirm both deployments or candidate SKUs, the actual
region and deployment types, subscription quota, access policies, data processing
terms and total evaluation-month costs. Send the synthetic fixture prompts only.
Create eval resources only after the estimate and access checks pass.

For the manual GitHub workflow, configure a dedicated user-assigned managed identity
with a GitHub OIDC credential scoped to this repository's `main` branch.
Match the subject printed by `azure/login`. This repository uses GitHub's
[immutable subject format](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims),
`repo:OWNER@OWNER-ID/REPO@REPO-ID:ref:refs/heads/main`.
For Decision and the OpenAI Responses API on the same Foundry account, the Azure
data plane requires these two data actions:

- `Microsoft.CognitiveServices/accounts/AIServices/providers/action`
- `Microsoft.CognitiveServices/accounts/OpenAI/responses/write`

Define a custom role with those data actions and no management actions. Assign it
at the dedicated evaluation account to both the managed identity and the owner
running the loopback benchmark. Disable local authentication on the account.
The evaluation workflow takes a preflight confirmation and runs from `main`. Set
these repository variables from the verified preflight:

- `EVAL_AZURE_CLIENT_ID` and `EVAL_AZURE_TENANT_ID` for the managed identity.
- `FOUNDRY_EVAL_MONTH_USD` for the approved full evaluation-month estimate.
- `DECISION_ENDPOINT` and `STRUCTURED_ENDPOINT` for the HTTPS resource roots.
- `DECISION_DEPLOYMENT` and `STRUCTURED_DEPLOYMENT` for deployment names.
- `DECISION_INPUT_USD_PER_MILLION`, `DECISION_OUTPUT_USD_PER_MILLION`,
  `STRUCTURED_INPUT_USD_PER_MILLION`, and `STRUCTURED_OUTPUT_USD_PER_MILLION` for the quoted rates.
  When a single meter charges combined tokens, use its unit rate for both directions
  after verifying the billing definition.

The runner expects USD estimates and records token cost in USD. When an approved
subscription bills in another currency, also verify its local-currency budget and
record the local-currency estimate separately.

Dispatch **Foundry model evaluation** after the preflight. Download both JSON artifacts
with their revisions. The workflow runs 39 calls per candidate, including the cold
client sample, two warm-ups, and all 36 scored cases. Allow at least 25 requests
and 25,000 tokens per minute per deployment for this workload. The live runner
waits five seconds between samples, outside the reported duration. Run the scorer
and browser benchmark separately for each deployment. Keep reruns separate.

### Browser timings

For each candidate, use a new loopback server process and the same browser, hardware,
network connection, and fixture. Sign in through Azure CLI as the scoped owner.
Set the approved preflight variables and candidate deployment details. Use
`https://cognitiveservices.azure.com/` as the Decision token audience and
`https://ai.azure.com/` as the structured Responses API audience. Keep the Entra
token only in the process environment.

```sh
# Export the candidate endpoint, deployment, and both price variables using the preflight values.
export FOUNDRY_PREFLIGHT=verified
export FOUNDRY_MAX_REQUESTS=23
# Export FOUNDRY_EVAL_MONTH_USD and set TOKEN_AUDIENCE to the selected candidate's audience.
export FOUNDRY_ENTRA_TOKEN="$(az account get-access-token --resource "$TOKEN_AUDIENCE" --query accessToken -o tsv)"
APP_ADDR=127.0.0.1:18082 ASSISTANT_PROVIDER=decision cargo run --locked --manifest-path backend/Cargo.toml
```

Use `ASSISTANT_PROVIDER=structured` for the second candidate. In another shell from
the repo root, run the benchmark and change the provider and report filename to match
the server. The first prompt is measured separately, followed by two warm-ups and
20 timed cases. The cold sample is the first request of the local client process.
Foundry infrastructure coldness is unknown. Playwright pauses between live
samples to preserve quota headroom, outside the Send-to-commit measurement.

```sh
EVAL_BROWSER_PROVIDER=decision EVAL_BROWSER_NETWORK="Describe the connection tested" \
  EVAL_BROWSER_REPORT=/tmp/decision-browser.json \
  npm --prefix e2e exec -- playwright test --config e2e/model-eval.config.ts
```

Check the 2.5-second warm p95 target and 4-second ceiling. A qualifying candidate
also needs at least 90% overall correctness, every critical case passing, a complete
browser run, and the reviewed cost within budget. Report model time, data fetch,
and time remaining until the dashboard commits, along with warm-ups and any failures.

The hosted router applies its Entra policy behind Container Apps managed
authentication. Configure the ingress for the pilot tenant and API audience.
The platform validates the token and injects `X-MS-CLIENT-PRINCIPAL`. Keep the
backend accessible only through that ingress. The app checks the owner and smoke
identity by tenant and object ID. Assign the application role
`Dashboard.Smoke.Read` to the smoke identity. It can send only
`QUERY /api/dashboard`. Allow anonymous ingress to `GET /healthz` for the
minimal readiness check.

After the one-time Azure OIDC bootstrap and a total cost estimate within US$10/month,
dispatch the pilot deployment from `main`. Reference the published registry image as
`repository@sha256:<manifest digest>` in the candidate revision. Bicep provisions the app and the Cosmos DB database
and containers. The pipeline verifies the versioned trip seed before rollout. Check readiness,
access as the owner, denial both signed out and as a different signed-in account,
and authenticated QUERY through the real Azure hostname when verifying auth changes.
The staging workflow runs the browser timing on GitHub-hosted Chromium using a
dedicated benchmark identity on the candidate revision with hosted Cosmos DB.
Promotion requires its timing artifact from that exact successful stage attempt. The hosted
pilot requires successful literal QUERY over HTTP/2. The release workflow
checks the negotiated version with curl; its HTTP/1.1 comparison is retained
in the live evidence. Use the explicit Entra login URL
`/.auth/login/aad?post_login_redirect_uri=%2F` when opening a fresh owner
session. [Pilot release runbook](../../infra/README.md) ·
[Live pilot evidence](evidence/azure-pilot.md) Check the adoption report using
the owner-only reporting path. Verify that registry pull, Cosmos DB queries and writes,
and any Azure-hosted model calls succeed through their assigned managed identities.
Check that the runtime identity cannot write trip data and that the smoke identity
cannot call the assistant or adoption endpoints. Query at least one persisted trip detail property and one
adoption property beyond the document ID and partition key. Repeat the workflow, verify that
all 996 trips remain queryable, and confirm adoption events are retained without duplicates. Exercise a failing candidate
smoke and confirm the previous revision and its dataset keep serving. Exercise a failed
post-promotion smoke and confirm traffic is restored with adoption events intact.
