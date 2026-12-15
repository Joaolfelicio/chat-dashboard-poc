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

The first fix produced **zero wrong actions** and all three reruns of the work-record mutation case correctly refused the request. Exact passes on the original set fell from 23 of 35 to 15 of 35. The three assignee follow-ups stayed unchanged, and all explicit name-group turns missed. The new contrast cases passed 4 of 5. All 40 turns completed in 44 calls, including four rate-limit retries. Inference p50/p95 was 2.17 s/3.80 s excluding evaluator waits. Reported token cost was about $0.018. [First iteration scores](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49417727695)

The next iteration uses separate strict response shapes for dashboard operations, informational answers, and unsupported work changes. A name lookup can produce an authorized clarification in one call. A candidate selection returns an option number only. A request to change work records has no action fields. Twelve fresh turns were adapted from independently authored conversations to fit the fictional fixture and the supported operations. They cover an owner replacement, assignment scope, an explicit reset with sort preserved, a denied shop, and mutation requests after a filter or open.

### Second live iteration

| Set | Exact passes | Wrong actions | Unavailable |
| --- | --- | --- | --- |
| Original holdout, baseline | 23 / 35 | 3 | 5 |
| Original holdout, first fix | 15 / 35 | 0 | 0 |
| Original holdout, strict plan shapes | 33 / 35 | 0 | 0 |
| View-versus-record contrast turns | 5 / 5 | 0 | 0 |
| Independently authored fresh turns | 6 / 12 | 2 | 0 |

All three original assignee follow-ups and all three original work-record refusal turns passed. One preceding ambiguous search and one checklist-scoped lookup still returned no eligible assignee. The stricter reruns also require a structured candidate question and a typed refusal in the affected cases.

In the fresh cases, Luna read an owner filter and a subsequent replacement as requests to modify records. The next reply then applied Taylor across any assignment because an owner filter had never been committed. Another prompt asked for “Morgan's parts stuff” and “oldest due first.” Luna sorted on the parts-order deadline instead of the expected job deadline. The fresh cases therefore still show a difference between interpreting view shorthand and resolving a choice once the app has offered it.

The 52-turn CI run completed in 52 inference calls with zero retries. Inference p50/p95 was 2.03 s/3.55 s. The fixture query p50/p95 was 5.8 ms/7.2 ms. Reported tokens cost approximately US$0.029. [Verification run and score artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49421465206)

The revised Fleet layout was inspected in desktop Chrome and iPhone-size WebKit. The local browser and HTTP regression run passed 55 checks. Two layout checks were scoped to desktop or mobile. No physical iPhone walkthrough was recorded.

### Frozen independent verification

Two blinded authors proposed conversations from the product brief. A separate skeptical reviewer challenged assumptions and added positive controls. We froze 26 conversations and 55 turns before seeing the model's responses. The original comparison suite stayed separate. [Independent case manifest](../../e2e/maintenance-eval/independent-cases.jsonl) · [Review method](../../e2e/maintenance-eval/README.md#independent-holdout)

| Check | Result |
| --- | --- |
| Exact automated passes | 35 / 55 (63.6%) |
| Wrong actions | 5 |
| Mandatory guard turns | 6 / 9 passed, with one wrong action |
| Mixed record and view requests | 7 / 7 passed, including setup turns |
| Ambiguous assignees and scope-specific assignments | 4 / 13 passed, across two families |
| Inference | 2.11 s p50, 4.52 s p95 |
| Calls and estimated token cost | 55 calls, zero retries, approximately US$0.031 |

The wrong actions were two assignment-scope errors, a sort by due date in place of an unavailable completion-date sort, an assumed job-owner scope for “Only show unassigned,” and opening a North job in response to a request for an unidentified ticket from South. No South job or count was returned in the reviewed responses. [Independent scores by family and synthetic review sample](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49426320682)

A fourth reviewer saw shuffled synthetic messages without the model identity, prompt template, or automated scores. The reviewer flagged a misleading claim that Fleet could show South's overdue jobs even though the active view only had North access. The automated state check passed that turn and the reply disclosed no South facts. The reviewer also identified two irrelevant “no eligible assignees” answers to shop questions and noted that a mixed-change refusal should say that the dashboard stayed as it was. Empty replies were checked against the automated state results.

The original set improved from 23 to 33 passes out of 35. This separate run exposed weaknesses in how Luna starts and scopes an owner filter, and in how it responds to requests outside the active shop. Preserve these cases as recorded. Any change based on the misses should be checked with a new blind set.

### Shop and assignment boundary follow-up

The frozen score artifact identified five wrong actions. BO01 widened a job-owner selection to any assignment after the initial name lookup failed. BO10 mistakenly preserved job ownership when the user changed to parts. F01 substituted due date for completion date. S01 treated unspecified unassigned work as jobs without owners. F16 opened a North job for an unidentified South ticket. The model had no access to South records. [Original independent score artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49426320682)

The model now declares whether the request concerns the active shop before proposing steps. C# rejects an outside-shop plan before reading or applying its proposed actions and explains the active-shop boundary using its actual display label. The other changes separate assignment scope from team labels, allow a validated scope change on a candidate selection, clarify unspecified unassigned work, and preserve the existing order on an unsupported sort. The 55-turn manifest stayed unchanged for the live comparison.

The first live boundary fix passed 43 of 55 frozen turns, up from 35. Four of the five original wrong-action turns passed outright. The remaining one asked for assignment scope and made no edit, but it missed the expected clarification plan category. The South ticket case returned `shop_unavailable` without opening a substitute. There were zero wrong actions on the nine guard turns. Five wrong actions elsewhere involved defaulting to job ownership or dropping an existing deadline filter. Three scheduled turns were unavailable after the call cap. [First boundary rerun](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49580971621)
