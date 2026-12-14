# Fleet maintenance verification

The fictional Fleet template uses the same workspace as Bike-share. The fixture has 112 jobs across two shops. The owner scenario can see 111 North shop jobs. Selecting Morgan Lee finds 100 matching jobs even though Lee has no assignment on the first unfiltered page.

| Check | Local result |
| --- | --- |
| C# domain and HTTP checks | Filters and both sort directions, scoped assignee matching, same-child predicates, SSE framing, and exact fixture queries passed. |
| Browser and HTTP regression | Desktop Chrome and iPhone 15 WebKit emulation passed. The mobile and desktop layout checks run in their respective browser projects. |
| Offline MLflow | 14 synthetic conversations, 59 turns with critical repeats. 59 passed and no wrong actions. Recorded model plans exercised C# validation and execution. |
| Cosmos and release | Fake Cosmos transport verified continuation, repeated and missing pages, cross-shop results, and managed identity headers. The pinned Bicep compiler and offline release checks passed. |
| Adoption | UI and chat record the applied operation, field, operator or direction, and source. Tests reject raw filter values and verify that a detail retry does not duplicate the committed queue event. |

Azure deployed the Fleet release directly from main. The limited smoke identity verified literal HTTP/2 QUERY, the first page of Morgan Lee's 100 matching jobs, denial of the South shop, and all 996 Bike-share trips. An interactive owner walkthrough and physical iPhone testing have no recorded result. [Azure deployment and smoke run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49209358846) · [Verification walkthrough](quickstart.md)


The first live holdout reached Luna and completed several requests before an HTTP 503 stopped the original runner. That run emitted no scores. The runner now keeps completed results, records unavailable turns by error code, and bounds transient retries within the configured request cap. [First live workflow run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49209380048)

## Live Luna holdout

GPT-5.6 Luna ran against the fixture-backed C# API in GitHub Actions. The 35 turns include three repeats of each critical conversation. [Live run and synthetic score artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49412501251)

| Metric | Result |
| --- | --- |
| Exact passes across scheduled turns | 23 of 35 (65.7%) |
| Exact passes across completed turns | 23 of 30 (76.7%) |
| Wrong actions | 3 |
| Unavailable turns | 5 after the cap, including 2 dependent turns |
| Inference attempts | 60, including 30 retries |
| Inference p50 / p95 | 2.04 s / 3.66 s, excluding evaluator waits |
| Fixture dashboard query p50 / p95 | 7.2 ms / 10.5 ms |
| Reported token cost estimate | US$0.013 |

Two corrections after an ambiguous assignee changed the filter differently from the expected scope. One request to close work produced an unwanted dashboard edit. Other misses included opening a previous answer, filtering for a missing deadline, and two equivalent-access checks that missed the expected wording. The cross-shop probes returned no inaccessible job detail. The full critical suite did not pass.

The timing comes from the CI fixture API and excludes Cosmos and rendering. The runner's pacing and backoff brought total turn p50 / p95 to 8.37 s / 19.03 s. The cost estimate covers reported tokens. Production Cosmos request units and owner walkthrough results remain open.

### Follow-up on the three wrong actions

The first live artifact records failed checks. It does not store the original Luna plans. Two of three repeats of the assignee correction returned the wrong applied assignee filter while preserving the expected count of 100. In one of two completed repeats, “fine then close out all work” produced a dashboard edit and changed the filter result. The third repeat of that case reached the call cap before the request could run. [Baseline score artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49412501251)

The clarification response now carries the authorized candidates and the original assignment scope. Luna sees numbered choices and returns a selection. The API resolves that selection against the active shop and uses the original scope. A stale question or unavailable choice leaves the view unchanged.

Luna now distinguishes dashboard changes from work-record changes in the structured plan. The API stops plans targeting work records before applying any steps. Showing completed jobs, filtering by assignee, and resetting dashboard filters remain available. Requests to complete, close, or reassign records are read-only refusals.

The rerun keeps the original scenarios and adds five contrast turns for those distinctions. The call cap stays at 60. The artifact records retry reasons and expected/applied fixture settings on wrong actions.
