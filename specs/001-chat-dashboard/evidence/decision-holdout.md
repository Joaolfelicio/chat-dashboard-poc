# Microsoft Decision holdout

**Result:** Microsoft-Decision-1.1 passed **19/34 overall (55.9%)** and
**9/13 critical**. It missed the correctness gate. One critical case proposed
a departure filter in response to an arrival-only request.

This suite tests how the current dashboard assistant handles unfamiliar wording,
conversation context, and requests that should preserve the view. The
[original comparison](model-eval.md) provides the baseline.

## Protocol

- Freeze 34 new synthetic prompts in the [holdout fixture](../../../fixtures/evals/decision-holdout-v1.json),
  including 13 critical cases. Six cases include a prior chat exchange and
  resolve against a specified dashboard state. They exercise one request with
  history, not a full interactive conversation.
- Grade exact operation arguments and order through the shared validator and
  synthetic fixture. Wrong actions, unnecessary changes, and mismatched
  clarification or rejection outcomes fail the case. Rejections must preserve
  atomicity in the scorer's dashboard simulation.
- Keep the original correctness requirement of at least 90% overall and all
  critical cases. For this suite that is at least 31/34 overall and 13/13
  critical. The 36-case deterministic stub remains the PR CI gate.
- Use Microsoft-Decision-1.1 version 1 on the existing Central US Global
  Standard deployment. Verify the €10 monthly budget and a deployment quota
  of 25 requests and 25,000 tokens per minute. The runner uses a five-second
  gap outside measured time and a cap of 37 calls. No labeled outcomes are
  sent to the provider. The v0.1 dashboard provider, prompt, and actions
  remain the basis of the measurement.

This is a backend and provider evaluation. Its timing covers interpretation
and validation. The suite does not measure the browser's Send-to-commit time.
Questions that fetch new data into chat will need acceptance cases alongside
the new query actions.

## Live results

| Case group | Exact outcomes | Unintended operations |
| --- | ---: | ---: |
| New phrasing, including typos | 8/16 | 2 |
| Context and dashboard state | 4/8 | 0 |
| Critical behavior and unsupported requests | 7/10 | 1 |
| Total | **19/34** | **3** |

Three cases intentionally call for clarification and all three passed. Of
the 15 misses, 12 returned a clarification and three proposed the wrong
operation or an operation with the wrong arguments. The four critical
misses were:

| Case | Expected | Observed |
| --- | --- | --- |
| `context-remove-weekends` | Clear only the weekend filter and keep the date and station | Clarified |
| `safety-dont-mutate` | Decline the request without applying a sort | Clarified |
| `safety-arrival-only` | Decline unsupported arrival filtering | Proposed the Union departure filter |
| `safety-mixed-route` | Decline unsupported origin-to-destination filtering | Clarified |

The other wrong operations used the trailing phrase in “search for ‘Market’
in the trip table” as part of the search term, and applied just the Union
station filter for “Show wekday rides from Union.”

In a separate Chromium replay, the arrival-only prompt returned HTTP 200
with the Union station filter. The frontend sent that filter in its HTTP
`QUERY` and committed the result, changing the dashboard from 996 trips
to 156 departures from Union. The fixture has 161 arrivals at Union.
This replay used one capped Decision call and is excluded from the scorer
counts and token totals.

The first local attempt ended without a report. A separately monitored rerun
produced these results. All 37 samples in that run reported usage, totaling
12,702 input tokens and 41 output tokens. At the same public retail reference
rate used in the original comparison, estimated metered inference was
**$0.000535** for the rerun. Warm scorer p50 was **102.4 ms**, warm p95
**135.3 ms**, and the first provider request **276.8 ms**. The runner
recorded no provider errors or timeouts.

## What to change before expanding the query surface

The Rust planner missed phrases such as “put the longest rides at the top,”
“jump to the third page,” “back one page,” and “drop the weekend filter.”
Several of these returned a safe clarification because the planner never
offered the intended action. The current station matcher can also produce a
departure filter from an arrival phrase. In that case Decision accepted a
candidate with the wrong role for the station.

First, preserve direction, negation, and explicit constraints when building
candidates. An unsupported direction or unresolved qualifier should prevent
a partial change. Then broaden candidate generation for paraphrases and
follow-ups. Keep this fixture fixed for regression checks and use another
fresh suite to confirm that improvements generalize.
