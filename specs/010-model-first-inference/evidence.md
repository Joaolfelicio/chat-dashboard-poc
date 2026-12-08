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

The revised structured model is the better candidate for the next
experiment in this sample. Its 21/22 combined result still misses the
critical gate. Neither model replaces the pilot interpreter based on these
results. Use fresh intent examples and score read-only behavior before
a cutover.

## Federated repeat on GitHub

The structured model scored 12/12 shared, 4/4 extended, and 6/6 held out
on the merged experimental revision. Decision reproduced 10/12 on shared
prompts, including the same two misses. The structured read-only count
miss from the direct verification passed on this repeat. A single 22/22
run does not establish that this case is stable. [GitHub Actions reports](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47954059351)
