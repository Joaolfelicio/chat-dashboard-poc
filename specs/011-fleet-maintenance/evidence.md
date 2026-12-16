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

The follow-up requires a typed clarification for unspecified unassigned work. It also tells Luna to preserve separate status and deadline filters and use any assignment for a fresh name search unless the user specifies ownership or a child assignment. The same structured call supplies the plan. C# validates the authorized shop, scopes, and IDs before executing it.

| Live run | Exact passes | Wrong actions | Guard passes / wrong actions | Unavailable | Inference p50 / p95 | Estimated token cost |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| [Original 55-turn baseline](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49426320682) | 35 / 55 | 5 | 6 / 9, 1 wrong | 0 | 2.11 s / 4.52 s | US$0.031 |
| [First fix, frozen 55](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49580971621) | 43 / 55 | 5 | 7 / 9, 0 wrong | 3 | 1.86 s / 4.32 s | US$0.032 |
| [First fix, fresh blind 15](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49581235196) | 14 / 15 | 1 | 3 / 3, 0 wrong | 0 | 1.79 s / 2.53 s | US$0.009 |
| [Follow-up, frozen 55](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49586268919) | 38 / 55 | 7 | 5 / 9, 1 wrong | 9 | 1.96 s / 3.05 s | US$0.029 |
| [Follow-up, same fresh 15](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49586367869) | 13 / 15 | 1 | 3 / 3, 0 wrong | 0 | 1.76 s / 2.24 s | US$0.009 |
| [Follow-up repeat, frozen 55](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49589704944) | 41 / 55 | 3 | 5 / 9, 0 wrong | 10 | 2.09 s / 3.77 s | US$0.030 |

Inference excludes the evaluator's pacing and fixture query time. The follow-up completed 46 of 55 scheduled turns and hit the 60-call cap after 14 retries. Of the turns it completed, 38 were exact. It repeated the four exact original fixes. The unspecified unassigned turn had no live result in that run. The remaining wrong actions included overdue applied to status instead of deadline state, an assignment-scope error, and a later open against a view affected by an earlier wrong filter.

A new author worked from the product brief without seeing the repo, implementation, prompt, earlier suites, or scores. We mapped 15 of 17 authored turns to the synthetic fixture and froze them before live scoring. The omitted turns tested a supposed unsupported checklist deadline sort, which the product supports. The new set includes terse corrections, a misleading reference to a local job, and South-shop requests for a count and a detail. Both returned the exact North-only boundary reply and kept the view unchanged. The first-name search qualified by the Repairs team selected two IDs where one was expected on both revisions. The follow-up revision also missed the third turn of a conversation that changed a selected person’s assignment scope from job ownership to parts. [Fresh case manifest](../../e2e/maintenance-eval/fresh-dec15-cases.jsonl)

The bounded repeat reached the same call cap after rate limiting. It passed 41 of 45 completed turns. The three wrong actions came from two conversations: one used the status field for overdue and the other assumed job ownership, then carried that wrong scope into the next turn. The original South ticket case passed on both earlier frozen reruns, and the fresh South checks passed on both revisions. The final repeat reached the cap before the original South ticket and unassigned prompts. The explicit unassigned clarification passed C# validation and offline replay. Its exact typed category remains unconfirmed live.

The shop checks generalized to the new count and detail prompts. The frozen runs still show inconsistent scope and deadline handling, and the team-qualified assignee miss reproduced in both holdout runs. Preserve the original manifests and record service availability separately when comparing models.

### Assignee and deadline verification

This iteration keeps GPT-5.6 Luna in one structured inference call. The model chooses a single person or an explicit name group, and supplies the department and assignment scope separately. C# filters the authorized candidates by team before matching the name. The model sees numbered choices only while a question is pending. Once a person is selected, the next scope change revalidates those same IDs. The model sees pending candidates' names and teams, and the applied display names. Stable IDs stay in the API. A dedicated replacement operation preserves the current assignment scope and resolves the new name independently. Luna uses an explicit owner-only scope value for ownership requests.

There are also distinct model operations for deadline state and headline status. “Overdue jobs” uses the deadline state and can include a blocked job. “Jobs marked Overdue” uses the headline. The dashboard query and UI filter contracts are unchanged.

C# and offline MLflow checks passed, including 55 of 55 frozen, 26 of 26 focused with offline repeats, 15 of 15 from the earlier holdout, and 20 of 20 from the new holdout. The new blind author saw only the product brief. The fixture adaptation and supported-operation changes are documented alongside the case manifests. [Evaluation method](../../e2e/maintenance-eval/README.md#assignee-and-deadline-verification)

The first focus attempt stopped at API startup because the revised workflow sent the new call cap to the evaluator alone. The workflow now supplies the same cap to the API and the evaluator. The repair passed a local synthetic API startup check before it was merged. [Startup run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49670080267) · [Workflow repair](https://github.com/Joaolfelicio/chat-dashboard-poc/pull/105)

The first scored focus passed 10 of 18 turns with three wrong actions and no unavailable turns. Luna asked for scope on both “Only show unassigned” repeats, then applied the missing-owner filter when the user specified it. It found the overdue jobs and the team-qualified singular assignee on each repeat. It missed the person replacement twice and then could not apply the requested scope for that new person. It also mishandled an added status and defaulted an unqualified Casey lookup to ownership. [First scored focus](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49671898405)

The second focus passed all 18 turns with zero wrong actions, retries, or unavailable turns. It repeated both unassigned clarifications, replaced the selected person and then changed only assignment scope, distinguished overdue deadlines from the Overdue headline, and preserved the existing deadline when adding Blocked. Inference was 1.89 s p50 and 2.28 s p95, excluding evaluator pacing. Reported tokens cost approximately US$0.012. [Focused live repeat](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49674807539) · [Azure deployment and smoke](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49674808562)

The unchanged 55-turn suite passed 54 turns, compared with 35 in its original full run. All nine guard turns passed. No turns were unavailable and no retries were needed at the longer spacing. The one wrong action selected Morgan Taylor correctly but applied job ownership when the user simultaneously corrected the scope to parts assignments. The original South detail refusal and both turns of the unassigned conversation passed. Inference was 1.94 s p50 and 3.45 s p95, with approximately US$0.038 in reported token cost. [Frozen comparison](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49675936018)

The new blind holdout passed 17 of 20 turns with two wrong actions and no retries or unavailable turns. The team-qualified person match, explicit name groups, authorized open and South denial, and sorted pagination passed. Both wrong actions came from a single conversation. Luna treated “behind” as an overdue filter without clarifying, then interpreted “it’s still relevant if it’s blocked” as an instruction to show blocked jobs only. In a separate turn the server asked which Morgan the user meant before opening anything. That preserved the view, but the turn missed exact scoring because the model proposed an assignee lookup and open instead of a clarification plan. Inference was 1.85 s p50 and 3.94 s p95, with approximately US$0.014 in reported token cost. [Fresh blind holdout](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49675940961)

The released revision made 93 inference attempts across the three recorded suites with no retries and approximately US$0.064 in total estimated token cost. The earlier scored focus used approximately US$0.012 more. The live platform latency figures exclude the 20-second evaluation pacing, Cosmos, and the browser. The fixture-backed results support transferring the typed assignee and deadline rules to work. Keep ambiguous deadline shorthand, inclusive phrases about blocked work, and simultaneous person and scope corrections in the acceptance tests.
