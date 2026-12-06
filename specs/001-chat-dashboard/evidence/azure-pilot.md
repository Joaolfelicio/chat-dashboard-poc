# Azure pilot verification

The first pilot was staged in Central US on December 6, 2026, using the
approved EUR-billed subscription. The monthly Azure budget alert is €10.
Azure subscription Cost Analysis showed €0.0303 in month-to-date evaluation
charges before provisioning. The Central US environment quota was five, with
zero in use. The projected Decision-only pilot and evaluation month was
US$5.18 at public retail rates. The actual Cosmos account received free tier
and Azure reported local authentication disabled.
[Cost estimate and review procedure](pilot-cost.md)

## Staging and smoke checks

| Check | Observed result |
| --- | --- |
| Deployment authorization | Main-only GitHub workflow signed in through the dedicated deploy identity using OIDC. |
| Image and first release routing | Stage artifact pins the ACR image by digest. The default hostname routed 100% to the readiness-only hold revision. The pilot revision was available at its separate label URL with zero default traffic. |
| Seed | Cosmos stored and re-read all 996 expected documents for `bike-share-v1`. The first run created 996 documents. |
| Candidate readiness and anonymous access | Candidate GET `/healthz` returned HTTP 200 with only `{"status":"ready"}`. The signed-out dashboard root returned 401. Explicit `/.auth/login/aad?post_login_redirect_uri=%2F` redirected to Entra. |
| Read-only smoke role | The federated smoke identity successfully queried the default, Union arrival, and Market-to-Union dashboards. The same job verified that the identity could not load the workspace or use trip details, the assistant, adoption recording, reporting, or a different dashboard HTTP method. |
| Cosmos roles | Runtime trip reads and adoption creates use distinct container scopes. The deploy identity can seed only trips. The owner token successfully queried the initially empty adoption report through the reporting command. |

[First Azure staging and smoke run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47672742681)

## Pre-promotion rejection

A separate release run used invalid timing evidence. The release failed during
stage evidence validation, before Azure deployment login or a traffic change.
The default hostname continued to serve the hold revision's readiness path
with HTTP 200.
[Pre-promotion rejection run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47673832079)

## Owner checks and ingress issue

The owner signed in to the staged workspace. The candidate committed one cold,
two warm-up, and all 20 warm action samples with Decision and hosted Cosmos DB.
Cold Send-to-commit was 786 ms. Warm p50 was 169 ms and p95 was 248 ms, below the
2.5-second target and 4-second release ceiling. Warm p95 model time was 78 ms,
data fetch was 52 ms, and rendering was 7 ms. The cold sample was the first
measured prompt in a fresh browser context.

Chromium responses over HTTP/2 matched the local fixture across 11 dashboard
queries, covering both station roles, ranges, text, duration, day and bike
filters, the three sorts, pagination, empty results, and invalid pages. Trip
715's point-read details matched the fixture. Twenty sequential dashboard
reads had a warm p95 of 425 ms, above the 300 ms planning target on the
owner workstation's connection.

| Probe | Negotiated protocol | Result |
| --- | --- | --- |
| Owner dashboard QUERY in Chromium | HTTP/2 | 200, 996 trips |
| Owner dashboard QUERY in Chromium with HTTP/2 and QUIC disabled | HTTP/1.1 | 400 |
| Signed-out dashboard QUERY from curl | HTTP/1.1 | 400 |
| Signed-out dashboard GET and POST from curl | HTTP/1.1 | 401 |
| Signed-out dashboard QUERY from curl | HTTP/2 | 401 |

The HTTP/1.1 rejection occurs even without the owner session and returns plain
`Bad Request`. The original pilot contract required literal QUERY on both protocols.
The app remains on the hold revision at the default hostname. The first protocol gate required successful smoke evidence for both protocols
before promotion.
A Microsoft Container Apps maintainer reproduced the same HTTP/1.1 failure
and HTTP/2 success on an echo app on December 2. Microsoft's issue remains
under investigation. The Envoy 1.40 release notes document support for QUERY
in its HTTP/1 method parser. The managed ingress version and its rollout date
are unverified.
[Microsoft Container Apps issue #1848](https://github.com/microsoft/azure-container-apps/issues/1848) ·
[Azure Container Apps networking](https://learn.microsoft.com/azure/container-apps/networking) ·
[Envoy HTTP/1 QUERY change](https://www.envoyproxy.io/docs/envoy/latest/version_history/v1.40/v1.40.0.html)

## Persisted adoption

The owner submitted one synthetic UI event and one synthetic chat event to the
hosted adoption endpoint. Initial submissions and identical replays returned
204. Both conflicting reuses returned 409. The owner Cosmos report returned
two persisted events across two active sessions in the isolated time window,
with chat interaction share and chat session share both 50%, and one chat event
attributed to a suggestion.

## Redeploy and enforced ingress gate

The second stage verified all 996 immutable trips and created zero trip
documents. An adoption report issued while the redeploy was in progress
returned temporarily unavailable. After the stage, an owner report for the
same isolated window matched the original two-event report exactly.

The workflow's limited identity received HTTP 400 on literal QUERY over
HTTP/1.1 and returned 996 trips over negotiated HTTP/2 on the same candidate.
The dual-protocol check failed before the workflow produced promotion evidence.
The Azure default hostname kept 100% of its traffic on the hold revision.
[Second Azure staging and protocol smoke run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47676257578)

## Owner-only HTTP/2 approval

On December 6, the owner approved HTTP/2 as the supported protocol for
literal QUERY in this pilot. Promotion requires a fresh smoke check on the
same candidate and digest used for owner timing. HTTP/1.1 remains a known
compatibility gap. The live rollback and promotion results follow.

### Live rollback exercise

The workflow rechecked the first owner-timed candidate over HTTP/2, routed
the default hostname to that revision, and passed the public read-only smoke
checks. A deliberate failure then exercised the workflow's rollback job.
Azure control-plane traffic showed 100% restored to the original hold
revision and 0% on the candidate. The rollback did not modify Cosmos data.
[Live rollback exercise](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47678129579)

### First promotion

A second promotion freshly rechecked the timed candidate, routed 100% of
default traffic to its immutable revision, and passed the public HTTP/2
fixture and route-limit checks. The default readiness endpoint returned HTTP
200 and the explicit Entra sign-in endpoint returned HTTP 302. Azure Cost
Analysis reported €0.0303 in posted month-to-date Actual cost across
the eval and pilot resource groups. Azure had not posted a separate pilot resource-group charge at the time of the query. Posted cost can lag usage.
The subscription's monthly €10 budget alert remains in place.
[Successful first promotion](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47678571220)

### First merge-triggered stage

The activation merge staged a new Azure revision. GitHub Actions skipped
the smoke job because the manual-promotion precheck was skipped earlier in
the workflow graph. The workflow now checks the successful release job's
result directly when deciding whether to run smoke. Default traffic stayed
on the published revision.
[First merge-triggered staging run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47679265624)
