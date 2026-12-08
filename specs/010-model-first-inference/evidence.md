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
