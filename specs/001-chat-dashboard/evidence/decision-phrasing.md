# Decision phrasing follow-up

**Result.** Both suites passed every critical case and recorded zero
unintended operations. Both missed the 90% exact-outcome gate.

This follow-up tests ordinary duration-sort phrasing, relative pagination, and
quoted searches on Microsoft-Decision-1.1. The 34-case holdout remains fixed
for regression coverage. The new 32-case fixture adds paraphrases and follow-ups
that were absent from the two earlier suites.

## Live results

Both suites ran on commit `c15b3ea` with Microsoft-Decision-1.1 in Central US.
The [GitHub Actions run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47584173193)
contains both JSON reports and the full evaluated commit. The local attempt
ended before writing a report. Only the completed workflow run is scored here.

| Metric | Holdout regression | Fresh phrasing |
| --- | ---: | ---: |
| Exact outcomes | 27/34 (79.4%) | 28/32 (87.5%) |
| Critical cases | 13/13 | 14/14 |
| Correct expected clarifications | 3/3 | 4/4 |
| Unintended operations | 0 | 0 |
| Invalid outcomes, errors, or timeouts | 0 | 0 |
| Correctness gate | Fail, needs 31/34 | Fail, needs 29/32 |
| Warm scorer p50 / p95 | 106.3 / 134.6 ms | 97.8 / 119.3 ms |
| First scorer request | 420.7 ms | 218.6 ms |
| Estimated cost for metered samples | $0.000456 across 31/37 | $0.000427 across 30/35 |

The first holdout scored 19/34 with 9/13 critical and three unintended
operations. The follow-up includes the intervening safety fixes and the
phrasing changes, so the score increase reflects them together.
[Initial holdout](decision-holdout.md)

Both runs include one first request and two warm-ups before scoring. The
five-second gap sits outside the measured duration. The scorer includes
local checks and provider operations. These timings cover interpretation
and validation. Local rules return no provider token usage. The cost row
uses the usage records and the public rate from the
[pricing preflight](model-eval.md#azure-preflight).

## What improved

- “Put the longest rides at the top” and “put the shortest trips first” chose
  the intended duration sort.
- “Back one page” resolved against the current dashboard state. The regression
  checked that the active filter and sort were carried into the browser query.
- A quoted search returned exactly the quoted term. The fresh suite verified
  that “Market then Union” and “back one page” remained text when quoted.
- The previous arrival-versus-departure error and the explicit no-change
  request both passed. The unresolved `wekday` prompt now requests clarification.
  Its original label requires both weekday and station, so it still counts as
  an exact-outcome miss.

## Remaining misses

| Suite | Cases still missed |
| --- | --- |
| Holdout regression | “42 minutes or more,” “third page,” “take all the filters off,” the two typo cases, “make those electric instead,” and “open that one again.” All seven asked for clarification. |
| Fresh phrasing | “Order the rides from longest to shortest,” “fourth page,” “please inspect trip 500,” and “reopen the trip we just looked at.” Three asked for clarification and the last returned unsupported. |

The next areas to isolate are ordinal pages and references to a prior trip.
The explicit trip-ID miss also shows that a candidate can be available and
the classifier can still abstain. Preserve these suites as regression
fixtures and use another unused set for the next generalization check.

[Evaluation inventory and commands](../evals.md)
