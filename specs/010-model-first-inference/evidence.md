# Model-first inference evidence

## Initial live comparison

Both models received the same 12 synthetic prompts and categorical filter
catalog. Neither received a parser proposal or an expected answer. The
structured model also received four separate examples with an extended
catalog for dates, minimum duration, and free text.

| Candidate | Exact shared | Critical | Unintended edits | Interpretation p95 | Estimated shared token cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Microsoft Decision 1.1 | 10/12 | 9/11 | 0 | 412 ms | $0.000337 |
| GPT-5.4-nano, structured output | 11/12 | 10/11 | 0 | 1615 ms | $0.002457 |

The structured model passed all four extended cases, including converting
“at least an hour and a half” into a minimum of 90 minutes while keeping the
route. It correctly handled the misspelling “eletric” and cleared the arrival
filter on request. Decision asked for clarification on the typo and labeled
the arrival clear unsupported.

For “No motor-assisted bikes for this view. Just the classic ones,” the
structured model returned both `set bikeType = classic` and `clear bikeType`.
The validator rejected the entire plan. The first run therefore missed the
critical gate for both candidates. Timings measure direct Azure inference
and local validation, excluding the five-second pacing interval, rendering,
and dashboard data fetches.

## Single-operation schema and a fresh holdout

The structured contract now gives each known field exactly one of `keep`,
`clear`, or `set`. A field can no longer appear in both a set list and a
clear list. The same validator still rejects unsupported values and
cross-field conflicts. The first malformed negation case passed after the
change.

| Structured model suite | Exact | Unintended edits | Interpretation p95 | Estimated token cost |
| --- | ---: | ---: | ---: | ---: |
| Original shared prompts | 11/12 | 0 | 1752 ms | $0.003084 |
| Extended catalog | 4/4 | 0 | 1953 ms | $0.001488 |
| Fresh spelling and wording holdout | 6/6 | 0 | 1846 ms | $0.001568 |

The holdout included “Wednsdays,” “riversde,” and a paraphrase of electric
bike, plus examples where the model had to preserve a filter or ask for
clarification. Its six requests were held out of the initial comparison.
The one miss on the original prompts was a read-only count. The model chose
the edit path and kept every field. The scorer correctly counted that as a
classification miss, even though it caused no dashboard changes.

## Federated repeat on GitHub

The structured model scored 12/12 shared, 4/4 extended, and 6/6 held out
on the merged experimental revision. Decision reproduced 10/12 on shared
prompts, including the same two misses. The structured read-only count
miss from the direct verification passed on this repeat. A single 22/22
run does not establish that this case is stable. [GitHub Actions reports](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47954059351)

## Expanded live coverage

The same 96 generated prompts went directly to both models with the same
categorical catalog and chat state. The structured model also received 32
prompts with the extended catalog. No provider request failed. The 252
deterministic checks each supplied an already-labelled plan and verified its
application separately. [Live GitHub Actions results and per-case reports](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47955604040)

| Candidate and suite | Exact | Critical | Unintended edits | Interpretation p95 | Estimated token cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Decision 1.1, shared | 82/96 | 14/19 | 1 | 319 ms | $0.002745 |
| GPT-5.4-nano, shared | 92/96 | 16/19 | 1 | 1769 ms | $0.024988 |
| GPT-5.4-nano, extended | 32/32 | 2/2 | 0 | 2260 ms | $0.012754 |

Decision was consistently faster and got all 14 arrival and 14 route
reversal cases right. It got 6/12 shared clear requests and 2/6 already-selected
requests right. In one case, “Where they pick up the bike should be Riverside”
produced edits to both the departure and arrival stations.

The structured model got all 14 departure and 12 shared clear requests
right. It also passed all 32 extended cases across category, date, duration,
text, and clear operations. With Monday already selected, “Only the Monday
rides” should have been a no-op. The model proposed clearing both station
filters. Two read-only questions were classified as no-ops instead of being
recognised as questions outside the filter experiment. The misspelled
“Laksde” prompted a clarification once.

### Current parser control

The same 77 shared requests whose expected outcome was a filter edit were
also replayed through the existing C# endpoint in deterministic stub mode.
The parser produced 75 clarifications and two unsupported outcomes, with
zero exact filter edits. The structured model produced 76 exact edits on
those same inputs. As a positive control, the C# endpoint passed all 14
existing deterministic Decision fixture cases. This comparison targets the
generated novel phrasings and measures the parser stage only. It is not a
score for the deployed system across its typical traffic or other operations.

## Initial Decision-first routing probe

The 39 filter-only prompts were evaluated directly against Azure. The
Decision-only arm reused the router response and declined handoffs. The
structured model ran on every prompt for the direct arm. The hybrid called
structured output only when Decision explicitly selected extraction.

| Path | Exact | Critical | Unintended edits | Transport failures |
| --- | ---: | ---: | ---: | ---: |
| Decision only | 15/39 | 10/15 | 2 | 2 |
| Direct GPT-5.4-nano | 34/39 | 11/15 | 3 | 0 |
| Decision plus structured handoff | 26/39 | 11/15 | 2 | 2 |

Decision selected the expected route on 27/39 requests, including 9/14
bounded, 10/13 extraction, 2/6 clarification and 6/6 out-of-scope cases.
The hybrid made 11 handoffs. The two initial Decision calls that timed out
remain in the result and make the observed hybrid p95 (about 15 seconds)
unsuitable as a normal-latency estimate. The direct arm's p95 was 5.57
seconds on this particular run. None of the three passed the quality gate.

## Messy conversations with a binary short circuit

The paired direct Azure run used GPT-5.4-nano for both direct requests
and delegated requests. It ran 30 turns across eight conversations and
replayed eight critical turns twice more at the same respective pre-turn
snapshots. Each model path advanced its own conversation on the first
trial only.

| Path | Exact first trials | Exact including repeats | Complete chats | Critical trials | Unintended edits | Calls | Inference p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct GPT | 23/30 | 30/46 | 3/8 | 10/24 | 8 | 46 | 2436 ms |
| Decision short circuit, then GPT when needed | 21/30 | 30/46 | 3/8 | 12/24 | 9 | 86 | 2916 ms |

Decision short-circuited 6/46 trials and delegated 40. It matched 30/40
labelled routing expectations. Both paths classified 32/46 turns
correctly relative to their own incoming states. These first reports
lacked complete token data for invalid plans, so their costs cannot be
compared. The runner now retains reported token usage even when it rejects a plan.

Both paths handled the fourth turn of the month correction and the chart
and trip no-op in all three trials. Both paths consistently applied a bar
chart change from quoted text that should have been a literal table search.
A read-only route follow-up failed all three trials for both paths. An
ambiguous seven-minute trip lookup passed once directly and twice with
routing. Repeats separate persistent failures on these snapshots from
observed variation. Neither path passed the rollout gate.

## Typed edit, read-only, and clarification results

A direct GPT-5.4-nano run evaluated 46 replay trials and 12 new held-out
turns. It used three distinct result types, sparse ordered edits, and
opaque references for quoted values. The expected outcome was available
only to the scorer. The replay now labels the Market follow-up as a
supported read-only count, so the earlier exact totals are not directly
comparable.

| Suite | Exact | Correct given incoming state | Correct result type | Unintended changes | Inference p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Replay | 36/46 | 39/46 | 40/46 | 2 | 2612 ms |
| Held out | 9/12 | 9/12 | 12/12 | 1 | 4260 ms |
| Combined | 45/58 | 48/58 | 52/58 | 3 | 4260 ms |

There were zero provider or invalid-output failures. The quoted table
search preserved the chart mode on all three repeats. The Market count
returned the correct count for the active filters and left the dashboard
alone on all three repeats.

The candidate passed 18/24 critical trials and 6/8 read-only trials. It
moved to page 4 instead of page 2 in a compound sort and pagination
request. One ambiguous seven-minute trip lookup added a minimum duration
filter instead of asking which trip to open. Another edit dropped an
active duration filter when the user clarified the station name. One
read-only answer returned the entire fixture count of 996 trips when
the filtered result contained 19.

The `model-first-intents` suite in the Model evaluation workflow produces a per-case report for the tested revision.

## GPT nano on ten new messy conversations

The GPT-5.4-nano deployment ran 40 turns across ten new four-turn
conversations. Each final turn ran three times against the same incoming
state for 60 total trials. This run used the existing prompt and schema.
The replay supplied recent user messages and dashboard state without
prior assistant replies. [Live GitHub run and per-case artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/48459179778)

| Measure | Result |
| --- | ---: |
| Exact, including repeats | 42/60 |
| Exact on first trials | 26/40 |
| Fully correct conversations | 4/10 |
| Correct relative to incoming live state | 46/60 |
| Correct result type | 51/60 |
| Critical trials correct | 24/30 |
| Read-only trials correct | 11/11 |
| Invalid plan outputs | 1 |
| Provider or transport failures | 0 |
| Inference p95, excluding request pacing | 9701 ms |

The scorer flagged six edits that differed from the expected outcome
for their incoming live state. Three also disagreed with the intended
conversation outcome. Two repeats of “wait no the 12 min one” added a
minimum duration filter even though the user was correcting a trip
lookup. The other trial asked for clarification. In a sort and
next-page request starting from page 3, the model sorted correctly but
jumped to page 4 instead of advancing from the reset page to page 2.

The remaining three flags were repeats of the same recovery. Nano had
failed to apply the e-bike filter at the beginning of a month
correction conversation. When the user said “take off the month, still
elec,” nano set the missing e-bike filter on every trial. That matched
the intended result, while the turn-local oracle expected the
view to have no filters because the e-bike filter had never been set. The artifact retains the
original six flags.

One quoted search used the literal identifier as free text in the wrong
operation. Validation rejected it before changing the dashboard.

## Nano follow-up contract results

The same GPT-5.4-nano deployment replayed the 60 messy trials and ran 20
trials from four new conversations. The new contract groups trip lookup
separately from edits, introduces explicit next and previous page
actions, and replays the observed assistant reply between turns. This
run tests those three changes together. The table compares distinct live
runs, so it cannot isolate the effect of any one change. [Live run and per-trial artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/48464171849)

| Measure | Prior messy replay | Revised messy replay | Revised fresh cases |
| --- | ---: | ---: | ---: |
| Exact | 42/60 | 53/60 | 10/20 |
| Correct given incoming state | 46/60 | 56/60 | 13/20 |
| Critical trials correct | 24/30 | 26/30 | 5/12 |
| Read-only trials correct end to end | 11/11 | 10/11 | 0/4 |
| Wrong state changes, excluding recoveries | 3 | 2 | 6 |
| Invalid plans or provider failures | 1 | 0 | 0 |
| Inference p95, excluding request pacing | 9701 ms | 2675 ms | 2383 ms |

The exact score across the revised groups was 63/80. “Go shortest first
and go to next pg” produced sort followed by next-page and landed on
page 2. In the replay trip correction, one trial ran the exact lookup
and correctly asked for clarification on the live state. The chat
still missed the end-to-end result because nano had skipped the original
pickup filter. Another repeat made a route filter edit when the user
was correcting the trip.

The fresh cases expose the main remaining issue. Nano applied a
duration filter for an ambiguous trip lookup and later paged when
the user supplied a trip ID. In the fresh count conversation, nano
changed the pickup to Central when the user asked for a temporary
count. The subsequent three read-only trials counted the altered
view correctly given their incoming state, but answered 111 instead
of the intended 115 for the original view.

The evaluator simulated assistant replies and used synthetic data.

## Single-call versus two-stage GPT nano

The comparison ran the same 53 trials in each arm, using GPT-5.4-nano
for every call. Each arm advanced its own dashboard and transcript from
its first trials. The two-stage arm classified intent first and then
limited extraction to that intent or clarification. [Live GitHub run and per-trial artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/48468811218)

| Measure | Single call | Two stage |
| --- | ---: | ---: |
| Exact across all trials | 32/53 | 44/53 |
| Exact on replay trials | 14/23 | 17/23 |
| Exact on fresh trials | 18/30 | 27/30 |
| Correct given incoming state | 38/53 | 49/53 |
| Critical trials correct | 16/30 | 24/30 |
| Read-only trials correct end to end | 12/15 | 12/15 |
| Wrong edits | 4 | 0 |
| Invalid plans | 1 | 0 |
| Provider or transport failures | 0 | 0 |
| Model calls | 53 | 106 |
| Inference p95, excluding pacing | 3417 ms | 4457 ms |
| Estimated token cost for the run | USD 0.03348 | USD 0.03171 |

The first-stage classifier matched the expected intent on all 53
trials in this sample. The two-stage arm correctly treated the
12-minute trip correction as a lookup and asked for clarification
after finding multiple matches. It applied a duration filter when asked
explicitly in the paired conversation.

The remaining read-only problem was carrying temporary query context
forward. The user asked to raise the minimum on a prior hypothetical
count that used Market dropoffs. The two-stage arm selected read-only
correctly on all three repeats, then counted with the dashboard
destination, Union. It answered 12 rather than the expected 10 and
preserved the dashboard throughout. In an earlier replay turn, it also
asked for clarification on the misspelling “unon,” even though the
router correctly chose edit.

## GPT nano with structured previous count context

The two paths each reran all 53 trials from the paired routing suite
and added 20 new trials. Both extraction paths received the previous
successful count's effective filters. The deployment and first-stage
router request stayed the same. Exact scoring in this run also checked
the effective count filters, which makes it stricter than the prior
run's count and state comparison. [Live run and per-trial artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/48482315071)

| Measure | Single call | Two stage |
| --- | ---: | ---: |
| Exact across all trials | 31/73 | 62/73 |
| Exact on the 53 replayed trials | 25/53 | 46/53 |
| Exact on new count context cases | 6/20 | 16/20 |
| Correct given incoming state | 40/73 | 68/73 |
| Critical trials correct | 12/42 | 35/42 |
| Read-only trials correct end to end | 12/33 | 25/33 |
| Wrong edits | 17 | 1 |
| Wrong edits on new count context cases | 6 | 0 |
| Invalid plans | 1 | 0 |
| Provider or transport failures | 0 | 0 |
| Model calls | 73 | 146 |
| Inference p95, excluding pacing | 2838 ms | 4228 ms |
| Estimated token cost for the run | USD 0.04859 | USD 0.04547 |

In the original regression, the user raised the minimum for a
hypothetical Market drop-off count. The two-stage path chose
`previous_count` on two of three trials. It returned 10 and preserved the
dashboard's Union destination. On the other trial the router chose edit
and changed the duration filter on the dashboard. The earlier run had
returned 12 under the wrong destination on all three trials.

The router matched the expected intent on 71/73 trials. Its other
routing miss turned “all the bikes that left Central” into a read-only
count, which affected subsequent turns. The added context also created
a choice the extractor can get wrong. In one replay, a question asking
for Tuesday used the previous Friday count as its basis and left the
Friday condition in place.

## Selective edit verification versus always routing first

Both GPT-5.4-nano paths replayed the same 73 trials from the structured
previous-count experiment. Both received structured count context in
extraction and used the same intent classifier. The selective path
called it only after a nonempty edit proposal. The classifier did not
see that proposal. When it disagreed, the assistant requested
clarification without applying the edit. [Live run and per-trial artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/48988885615)

| Measure | Verify only proposed edits | Always route first |
| --- | ---: | ---: |
| Exact | 38/73 | 71/73 |
| Correct given incoming state | 49/73 | 71/73 |
| Critical trials correct | 18/42 | 41/42 |
| Read-only trials correct end to end | 11/33 | 31/33 |
| Wrong edits | 2 | 1 |
| Invalid plans or provider failures | 0 | 0 |
| Model calls | 121 | 146 |
| Trials with one call | 25/73 | 0/73 |
| Inference p95, excluding pacing | 4121 ms | 4893 ms |
| Inference p95 on expected read-only turns | 4121 ms | 5581 ms |
| Estimated token cost for the run | USD 0.05793 | USD 0.04503 |

Selective verification vetoed 23 edit proposals. The expected intent
was a count in 12 of those trials and a trip lookup in 11. The veto
preserved state but did not complete either operation. On two repeats
of “make that last count Wednesdays,” both calls agreed to change the
dashboard filter. Always routing first also made one wrong edit when
“for that count do Fri only” was routed as an edit on the first
trial. Its two repeats passed.

Selective verification saved 25 calls and 772 ms at p95. Always routing first scored 71/73 here and 62/73 in the previous run of this suite.

## Full-catalog versus compact GPT nano routing

Both paths used two calls to the same deployment. The compact router
dropped the catalog from stage one. Stage two retained the full
catalog and count context. Each path ran 73 replay trials and 15 trials
from nine fresh turns written alongside the implementation. [Live run
and per-trial artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/48998180268)

| Measure | Full catalog | Compact router |
| --- | ---: | ---: |
| Exact | 76/88 | 72/88 |
| Exact on the 73 replay trials | 67/73 | 60/73 |
| Exact on the 15 fresh trials | 9/15 | 12/15 |
| Correct router decisions | 84/88 | 82/88 |
| Critical trials correct | 44/51 | 40/51 |
| Wrong edits | 1 | 3 |
| Invalid plans | 0 | 2 |
| Model calls | 176 | 176 |
| Router median input tokens | 578 | 311 |
| Router p50 / p95 | 1103 / 1581 ms | 1089 / 1498 ms |
| Extraction p50 / p95 | 1643 / 2425 ms | 1677 / 2511 ms |
| Combined inference p50 / p95 | 2760 / 3893 ms | 2817 / 3609 ms |
| Estimated token cost for the run | USD 0.05572 | USD 0.05128 |

The smaller request saved 267 median input tokens on the router.
Median router time changed by 14 ms. On the 39 first attempts where
both arms had identical dialogue and dashboard input, both routed
35/39 correctly and their median routing times were about 1.1 seconds.
The overall p95 fell by 284 ms, while the combined median rose by
58 ms. These results do not establish a reliable speed gain. Timing
covers provider calls and excludes benchmark pacing, data serving,
and rendering.

Both routers sometimes mistook “for that same number, weekdays instead
of sunday” for a dashboard edit. Recomputing exact, turn-local, and
wrong-edit results using the corrected no-op oracle below changed no
grades from the primary run. Neither arm passed the release gate.

### Independent audit and blind holdout

A separate reviewer wrote and labeled four conversations before
seeing the implementation, existing cases, model, or results. It
chose a unique route-duration fixture match before the run and then
audited the source without seeing any scores. The four conversations
cover a count/edit wording pair with different subsequent page
positions, a count refinement after a chart change, and a trip
clarification followed by an exact lookup.

The audit found that the expected-state executor could reset the page
on a same-value filter patch, while the actual plan executor correctly
preserved it. The harness now uses the same no-op semantics. It also
found that the exact score ignores whether clarification wording is
helpful, repeated trials are correlated, and the two paths can see
different histories after an earlier error. Report the blind results
separately and use first-attempt and matched-input slices to interpret
the aggregate. The audit found no direct gold-label leak. It did flag
that a prior quoted search can reappear in the dashboard state sent to
the model. That is still an open eval item.

Both paths got 9/9 distinct turns and 17/17 trials with no wrong edits.
The count/edit pair ended on pages 4 and 2 respectively, and counts
remained read-only. In the ambiguous trip case, both paths asked for
the duration and opened trip #555 after the user supplied it. The full
router's clarification also offered to pick the first matching ride.
Router p50 was 1081 ms full versus 1071 ms compact. Combined p50 was
2692 ms full versus 2788 ms compact. The p95 on 17 trials is the largest
observed value, so this small holdout is a quality spot check and not
strong evidence for tail latency. Keep the full-catalog router as the
control. [Independent blind run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49001024020)

## Foundry Luna router screening

Three paths used the same full-catalog classification request and the
same GPT-5.4-nano extraction step. The router in each path was
GPT-5.4-nano, GPT-6 Luna, or GPT-5.6 Luna. Each used 17 trials from the
four independently authored conversations, comprising nine distinct
turns and eight repeats. [Live router run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49005229489)

| Router | Correct route | Exact result | Wrong edits | Router p50 | Combined p50 / p95 | Estimated USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-5.4-nano | 17/17 | 17/17 | 0 | 1079 ms | 2647 / 4100 ms | 0.01009 |
| GPT-6 Luna | 17/17 | 16/17 | 0 | 1660 ms | 3304 / 4109 ms | 0.00856 |
| GPT-5.6 Luna | 17/17 | 17/17 | 0 | 1080 ms | 2685 / 3445 ms | 0.00953 |

GPT-6 Luna correctly routed “How many e-bike rides are on this route?”
to read-only. Nano extraction then counted 400 e-bike rides across all
routes, while the current route contained 11. The error was in query
scope. Neither router replacement showed a median routing speedup. The
observed GPT-5.6 Luna combined p95 was lower, but the p95 of 17 trials
is the slowest sample and includes the shared extraction stage. The run
made 102 calls and cost an estimated USD 0.02818 in model tokens.

The two pinned Luna versions were provisioned through CI on the existing
Foundry evaluation resource. The temporary management grant was removed
before scoring. [Provisioning run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49005122415)

## Single-call Luna screening

Both Luna models received the full schema, catalog, and previous-count
context in one request. The control routed and extracted using two nano
requests. Each path ran the same frozen 17 trials as the router screen.
[Live single-call run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49006325596)

| Path | Exact | Wrong edits | Calls | Inference p50 / p95 | Estimated USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| Two-call GPT-5.4-nano | 13/17 | 0 | 34 | 2667 / 4858 ms | 0.01023 |
| One-call GPT-6 Luna | 17/17 | 0 | 17 | 2335 / 4215 ms | 0.00499 |
| One-call GPT-5.6 Luna | 17/17 | 0 | 17 | 1469 / 1780 ms | 0.01002 |

Both single-call models answered all five read-only trials correctly
and passed the screening gate. In the control, the router chose
read-only for the all-trips count, but the extraction attempted both
to clear and set the departure filter. The validator rejected it.
All three repeats of a later refinement asked for clarification because
there was no successful previous count. That was one invalid result
and three downstream misses. The same nano control went 17/17 in the
router screen.

GPT-5.6 Luna had the lowest latency. GPT-6 Luna tied on exact results and cost about half as much in tokens. With 17 trials, p95 is the slowest observed request. The router and single-call screens used 170 calls and an estimated USD 0.05342 combined.

## Full single-call GPT-5.6 Luna evaluation

Each path ran the full 88-trial comparison and the separate 17-trial
independent fixture. That is 105 trials per path across 21
conversations and 63 distinct turns. The provider returned throttling
and server errors, so the workflow failed its provider-health check
after collecting all attempts. The uploaded report preserves those
failures as incorrect outcomes. [Full live run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49008502452)

| Measure | Two-call GPT-5.4-nano | One-call GPT-5.6 Luna |
| --- | ---: | ---: |
| Exact, all trials | 93/105 | 91/105 |
| Correct given incoming live state | 100/105 | 91/105 |
| Exact on the 88 broader trials | 76/88 | 74/88 |
| Exact on the 17 independent trials | 17/17 | 17/17 |
| First attempts correct | 55/63 | 59/63 |
| Conversations correct on every first attempt | 18/21 | 18/21 |
| Read-only trials correct end to end | 44/45 | 36/45 |
| Critical trials correct | 58/63 | 51/63 |
| Wrong edits | 1 | 1 |
| Provider failures | 1 HTTP 500 | 8 HTTP 429 |
| Invalid plans | 1 | 0 |
| Model calls | 210 | 105 |
| Inference p50 / p95, all attempts | 2834 / 3651 ms | 1724 / 2553 ms |
| Estimated USD for calls with usage | 0.06517 | 0.06047 |

The cost totals cover 209 of 210 nano calls and 97 of 105 Luna calls,
because the providers did not return usage on the failed requests.
Luna's median inference was about 1.11 seconds faster despite using
the full schema in its single request. These timings cover provider
calls and exclude benchmark pacing, data serving, and rendering.

The broader suite uncovered issues the independent screen did not.
Luna selected the previous count twice when no previous count was
available and asked for clarification on other explicit count
requests. On one repeat of “same sort, previous pg,” it returned
next-page and moved the dashboard from page 2 to page 3. The nano
control also made one wrong edit by turning a count refinement into a
weekday filter change. Neither arm cleared the rollout gate.

### Provider-error diagnostic

Only the nine provider errors were retried, once each, with 20 seconds
between requests and the original incoming dashboard, previous count,
and chat history. The failed nano extraction reused its original
successful route. All nine requests returned successfully. Luna
returned seven exact outcomes and one unnecessary clarification.
Nano returned one exact outcome. None of these retries caused a
wrong edit.

Replacing only the failed trials on those fixed inputs would give
98/105 for Luna and 94/105 for nano. This is a diagnostic rather than
a new end-to-end score because later turns still reflect the original
run and the retries were selectively paced. Keep 91/105 and 93/105 as
the as-run scores. On valid-plan turns, omitting provider failures and
rejected plans, Luna inference p50/p95 was 1738/2635 ms, versus
2839/3651 ms for nano.

The main run and diagnostic used 324 calls and reported approximately
USD 0.1315 in estimated model tokens, including USD 0.00585 for the
diagnostic. The EUR 10 budget was unchanged. GPT-5.6 Luna remains a
promising latency candidate. Address count-scope errors and
wrong-direction paging, and measure throttling on the intended serving
setup before promotion.

## Focused Luna count scope and paging results

Each arm ran 38 trials covering 22 regressions and 16 trials from four
fresh, independently authored chats. For the two Luna arms, the only
request change was hiding `previous_count` until a successful count
existed. Both arms retained the same paging actions. Spacing Luna
requests by at least 20 seconds eliminated provider errors in this run.
[Live Foundry report](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49048407619)

| Measure | Two-call nano | Luna, current | Luna, restricted count scope |
| --- | ---: | ---: | ---: |
| Exact | 32/38 | 33/38 | 35/38 |
| Exact on independent trials | 16/16 | 16/16 | 16/16 |
| Exact on first attempts | 18/22 | 19/22 | 20/22 |
| Conversations exact on all first attempts | 7/8 | 5/8 | 6/8 |
| Read-only trials exact | 15/19 | 16/19 | 18/19 |
| Critical trials exact | 21/24 | 21/24 | 22/24 |
| Wrong edits | 0 | 2 | 2 |
| Provider errors or invalid plans | 0 | 0 | 0 |
| Inference p50 / p95 | 3120 / 5981 ms | 1831 / 3232 ms | 1841 / 3509 ms |
| Estimated USD | 0.02460 | 0.02422 | 0.02433 |

Restricting count scope helped on the replay that asks for Friday's
count without changing the Tuesday dashboard. Both Luna configurations
still asked an unnecessary clarification on the hypothetical Central
pickup count. Both also moved forward on two of three repeats of
“same sort, previous pg.” This was the same failure seen in the full
evaluation. The fresh blind paging prompts passed in all arms.

The restricted candidate exceeded 90% exact but still made two wrong edits and missed two critical trials. The focused run used 152 calls and an estimated USD 0.07315 in model tokens.

## Explicit relative paging results

Both paths used the same one-call GPT-5.6 Luna deployment, restricted
count scope, and 30 trials. The candidate replaced the existing
`next_page` and `previous_page` steps with `relative_page` and a required
`forward` or `backward` direction. There were 14 replays and 16 trials
from four independently authored paging conversations.
[Live run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49052702278)

| Measure | Existing paging actions | Explicit direction |
| --- | ---: | ---: |
| Exact | 30/30 | 27/30 |
| Independent blind trials | 16/16 | 16/16 |
| Read-only trials exact | 8/8 | 8/8 |
| Critical trials exact | 21/21 | 18/21 |
| Wrong edits | 0 | 3 |
| Provider errors or invalid plans | 0 | 0 |
| Inference p50 / p95 | 1805 / 2224 ms | 1692 / 2115 ms |
| Estimated USD | 0.01743 | 0.01727 |

All three candidate errors were “same sort, previous pg.” The
candidate chose `forward` and moved page 2 to page 3 on every repeat.
The existing contract moved back to page 1 on all three repeats in
this run, after failing two repeats in the preceding focused run.
That variation is a reason to retain this regression. A valid plan
shape did not resolve the direction error.

The original artifact's top-level deployment metadata inherited the
generic Luna comparison metadata and lists an unused router. Both
executed arms used the same configured GPT-5.6 Luna client. The
metadata now derives its entries from the active arms, and a mocked
run verified both deployment labels and all 60 requests.

The run used 60 requests and an estimated USD 0.03470 in model tokens. Keep `next_page` and `previous_page` as the baseline.

## Full Luna replay with restricted count scope and existing paging

One-call GPT-5.6 Luna replayed the same 105 trials as the earlier full
comparison. The request offered `previous_count` only after a successful
count and kept `next_page` and `previous_page`. Request starts were spaced
at least 20 seconds apart. [Live run and per-trial report](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49057783379)

| Measure | Result |
| --- | ---: |
| Exact across all trials | 100/105 |
| Exact on the 17 independent trials | 17/17 |
| Exact on first attempts | 61/63 |
| Conversations exact on all first attempts | 19/21 |
| Read-only trials exact | 40/45 |
| Critical trials exact | 58/63 |
| Wrong edits | 0 |
| Provider errors or invalid plans | 0 |
| Model calls | 105 |
| Inference p50 / p95, excluding pacing | 1851 / 2625 ms |
| Estimated token cost | USD 0.06574 |

All five misses were repeats of “leave my view. how many here again?”
in two paired conversations. After a temporary Central count, Luna
reused that count's scope on all three repeats and returned 21 instead
of the 26 trips on the active Market dashboard. After a Central filter
edit with no previous count, it asked for clarification twice instead
of returning 21 from the dashboard. All five outcomes preserved the
dashboard. “Same sort, previous pg” moved backward on all three repeats.

The earlier full run scored 91/105 for Luna and 93/105 for two-call
nano. That run also had provider failures. The current run combines
new request pacing with the schema restriction, so the difference
cannot isolate either change. It reached 95.2% exact and made no wrong
edits, but the five critical failures still block promotion.

The paired misses point to one behavior to test next. Make the
distinction between the current dashboard and a prior temporary query
clearer in the model's input and count contract. Test both scopes with
independently written paraphrases before another full replay.

## C# API smoke test with GPT-5.6 Luna

GitHub Actions ran the opt-in C# Minimal API against the synthetic
bike-share fixture and made eight single-call Luna requests. This run
checked the application path from the HTTP request through model
interpretation, validation, and response serialization. It also checked
the follow-up count against the dashboard data endpoint. [Live run and artifact](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49063690545)

| Measure | Result |
| --- | ---: |
| Exact API responses | 7/8 |
| Dashboard edit and trip lookup cases exact | 5/5 |
| Read-only counts exact | 2/3 |
| Unintended actions on read-only requests | 0 |
| API or provider errors | 0 |
| Interpretation p50 / slowest request | 1.87 / 2.84 s |
| Reported input / output tokens | 21,390 / 557 |

The API handled a misspelled station, sort followed by next page, a
previous-page follow-up, a quoted literal search, and an exact route and
duration lookup. The temporary count returned 21 and its effective filters.
A follow-up narrowed that count to 13. A separate follow-up asking about
the current view reused the temporary count and returned 21 instead of 26.
The dashboard stayed intact on all three count requests.

The first smoke run uncovered a serialization error when a filter patch
referenced a disposed JSON document. The fix copies the returned values
and includes a regression check that writes the response after the client
returns. [First run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49062930347) · [Fix](https://github.com/Joaolfelicio/chat-dashboard-poc/pull/79)

This smoke run verifies the C# integration using a fixture on the runner.
For pilot promotion, retain the broader eval and cover existing rankings,
comparisons, and lookup follow-ups beyond exact selectors.

## C# Luna rankings, comparisons, and flexible trip lookup

The opt-in C# API ran five four-turn conversations against live
GPT-5.6 Luna and the synthetic fixture. The ordinal lookup and the
ambiguous-duration request each ran three times against the same
incoming state. Only the first trial advanced each conversation. The
model provided the typed plan and the API computed the rankings, counts,
and matching trip IDs. [Analytics eval and per-trial report](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49068865357)

| Conversation | Exact |
| --- | ---: |
| Correct a ranking's month and direction, then open the second result | 6/6 |
| Change a comparison group and date, then compare weekdays and weekends | 4/4 |
| Clarify a 21-minute lookup, correct its date and duration, then reopen | 6/6 |
| Open the longest and shortest trips, then resolve a tied duration by date | 4/4 |
| Clarify an unspecified metric, reject an oversized ranking and duplicate groups, and compare quoted stations | 4/4 |
| **Total** | **24/24** |

All 20 first trials passed. There were zero wrong actions and zero API
errors. Interpretation was 2.63 seconds at p50 and 3.81 seconds at p95,
excluding request pacing. The run reported 134,859 input tokens and
4,261 output tokens.

The eight-case C# smoke suite also passed on this revision, including the
current-view count that missed on the earlier run. Median interpretation
was 1.79 seconds. The expanded contract used 44,929 input tokens across
those eight cases, compared with 21,390 on the earlier smoke run.
Together the two runs used about USD 0.042 in model tokens at the
configured rates. The EUR 10 subscription budget stayed in place.
[Baseline replay](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49069696268)

These prompts were written alongside the implementation. They cover
known operations and difficult follow-ups on this fixture. An independent
holdout and a broader replay are separate checks before pilot promotion.

## Independent Luna holdout and full C# replay

Both live runs used the expanded C# plan contract and the same revision.
The holdout author saw the fixture and the supported features before
writing and labeling the prompts. The author had no access to the
model prompt, implementation, earlier cases, or scores.
[Independent holdout](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49076287424) · [Full C# replay](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49076807932)

| Measure | Earlier direct Luna replay | Expanded Luna through C# | New independent holdout through C# |
| --- | ---: | ---: | ---: |
| Exact | 100/105 | 103/105 | 16/16 |
| Exact first attempts | 61/63 | 62/63 | 16/16 |
| Wrong actions | 0 | 0 | 0 |
| API or provider errors | 0 | 0 | 0 |
| Interpretation p50 / p95 | 1.85 / 2.62 s | 2.02 / 3.53 s | 2.35 / 3.36 s |
| Input tokens | 277,984 | 576,709 | 89,023 |
| Output tokens | 8,453 | 8,563 | 1,909 |
| Estimated model token cost | USD 0.06574 | USD 0.12562 | USD 0.02010 |

The 16 new turns covered four full conversations. Luna switched a
pickup comparison to drop-offs, reported a tie, opened the eighth trip
in a ranking, and asked for clarification on the nonexistent ninth
result. It clarified a duplicate route and a tie for longest duration,
then opened the right trip after the user added a distinguishing detail.

The broader replay used the same 105 labeled trials as the earlier
direct-model run. The API returned 43/45 exact read-only outcomes,
61/63 critical outcomes, and 17/17 on the older independent subset.
Both misses were repeats of the existing current-view count regression.
Luna reused the temporary Central scope and returned 21 instead of
showing the 26 trips from Market. It preserved the dashboard in both
cases. The replay still misses the pilot gate of all critical trials
passing.

The expanded run used the C# endpoint, the browser's four-message
history, and the larger schema. The earlier direct harness used up to
eight messages and a smaller schema. The two runs share fixtures and
state expectations, and the changes in harness, schema, and live
sampling prevent attributing the score or latency difference to any
one change. Timing excludes benchmark pacing, the browser, and the
pilot data service. The holdout p95 is the slowest of 16 requests.
The two new runs used approximately USD 0.146 in model tokens.

## Summary

- **Start with typed plans.** Give the model a dashboard catalog and current conversation state. Have the API validate the returned operation, determine which data to query, and apply edits in order. The bike-share examples exercise dates, categorical filters, durations, and literal text without requiring a regex rule for each wording.
- **Make follow-up scope explicit.** Keep the previous successful count's effective filters separate from the dashboard filters. Offer `previous_count` only when that context exists. Score the effective filters as well as the returned number, since different queries can return the same count. Track wrong edits separately from missed answers.
- **Use two-call nano as a comparison.** Routing before extraction helped distinguish dashboard edits, read-only requests, and lookups. Decision-first delegation, verifying only proposed edits, and shrinking the router catalog all had quality or latency trade-offs worth preserving in the benchmark history.
- **Use one-call GPT-5.6 Luna as the leading experimental candidate.** With restricted count scope and the existing paging actions, it reached 100/105 exact at 2.62 seconds p95 with zero wrong edits. Current-view versus previous-count follow-ups accounted for all five misses. Keep that paired regression and use two-call nano as the control before deciding whether to ship. The expanded C# contract also scored 24/24 on its ranking, comparison, and lookup eval and 8/8 on the earlier API smoke cases.
- **Use the work dashboard's own cases before shipping.** The PoC uses synthetic bike-share data and measures inference before data access and rendering. Repeat the comparison with representative work filters and multi-turn conversations, including independently written cases. Measure inference and data-query latency separately, then measure the time until the UI renders the result. Evaluate accuracy first, then latency and token cost. Keep provider failures visible in the as-run score.

The results here are experimental. The deployed pilot still uses its existing inference path.
