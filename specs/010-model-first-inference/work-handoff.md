# Dashboard chat inference comparison

This handoff summarizes what the personal PoC measured and what to test
when integrating with an existing enterprise assistant. The fixture has
996 synthetic bike-share trips. The model behavior and action contracts
are the reusable parts. Business fields, authorization, and data-serving
latency need to be measured in the work environment.

## Models and inference paths

| Path | Calls per turn | What the model does |
| --- | --- | --- |
| Microsoft Decision 1.1 alone | 1 | Chooses from bounded options and declines requests that require extraction. |
| Decision first, with GPT nano handoff | 1 or 2 | Decision handles supported simple cases and sends the rest to GPT nano. |
| GPT-5.4-nano, single structured call | 1 | Classifies the intent and produces the typed plan together. |
| GPT nano, always route first | 2 | The first call chooses an intent. The second extracts within the selected schema or asks for clarification. |
| GPT nano, verify proposed edits only | 1 or 2 | An initial call produces the plan. A second independent intent check runs for a nonempty edit. A veto preserves the view and asks for clarification. |

The experiments use live Azure AI Foundry endpoints and record results
through GitHub Actions. The structured GPT runs use the Responses API,
strict JSON schemas, low reasoning effort, and a 1,200-output-token
limit. Each two-call path uses GPT nano for both calls. The PoC router is
our own intent-classification prompt. Microsoft Decision and the Foundry
model router are separate products. The deployed pilot still uses the
earlier parser and Decision verification.

## Measured comparisons

Compare rows within each trial set. The suites use different prompts and
scoring rules, and the longer conversational suites include repeated
guard cases. Timings exclude deliberate request pacing, data-service
queries, and rendering.

| Trial set | Decision or hybrid | GPT nano result | What the comparison showed |
| --- | --- | --- | --- |
| [Shared filter suite](evidence.md#expanded-live-coverage) | Decision 82/96 exact at 0.32 s p95 | Single-call nano 92/96 at 1.77 s p95 | Decision was fast and nano was more accurate on those shared filters. |
| [Filter routing probe](evidence.md#initial-decision-first-routing-probe) | Decision 15/39 exact and Decision-to-nano 26/39 | Direct nano 34/39 | Decision routing reduced exactness on this sample. |
| [Messy conversations with Decision routing](evidence.md#messy-conversations-with-a-binary-short-circuit) | Decision-to-nano 30/46 exact, 9 unintended edits, 86 calls, 2.92 s p95 | Direct nano 30/46, 8 unintended edits, 46 calls, 2.44 s p95 | The hybrid used 40 additional calls with the same exact score. |
| [Nano with structured previous-count context](evidence.md#gpt-nano-with-structured-previous-count-context) | Single call 31/73 exact, 17 wrong edits, 73 calls, 2.84 s p95 | Always route first 62/73, 1 wrong edit, 146 calls, 4.23 s p95 | Intent routing preserved the dashboard much more often on these cases. |
| [Latest paired nano rerun](evidence.md#selective-edit-verification-versus-always-routing-first) | Selective verification 38/73 exact, 2 wrong edits, 121 calls, 4.12 s p95 | Always route first 71/73, 1 wrong edit, 146 calls, 4.89 s p95 | Verification vetoed 23 bad proposals but could only clarify. Routing first completed many of those requests. |

The latest two-stage run used an estimated USD 0.045 in model tokens
across 73 trials, versus USD 0.058 for selective verification. The same
two-stage configuration scored 62/73 on the previous run. The latest
71/73 result still missed the rollout gate because one count follow-up
changed a dashboard filter. The gate requires at least 90% exact, all
critical trials correct, and zero unintended edits. See the [full
evidence](evidence.md) for the other revisions, case details and reports.

## Where to reduce latency

1. **Measure both model stages and the rest of the request.** In the
   [latest paired run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/48988885615),
   the routing call was 1.09 s p50 and 1.68 s p95. Extraction was 1.73 s
   p50 and 2.47 s p95. The p95 of the combined path was 4.89 s. Stage
   percentiles do not add up to the combined percentile. In the work
   assistant, measure time to acknowledgement and time to final result,
   with individual spans for routing, extraction, data fetch, and
   rendering. Include warm and cold data-service calls.
2. **Keep routing first and benchmark a faster classifier.** Removing
   the filter catalog reduced router input tokens, but the median
   router latency moved by only 14 ms in the paired experiment and the
   compact path made more wrong edits. Keep full-catalog nano as the
   control. Test lower reasoning effort on the router or GPT-6 Luna as
   the router, one change per run, with the current nano extraction
   fixed. Measure routing accuracy, exact outcomes, wrong edits, and
   stage latency. Azure lists Luna for structured Responses and for
   the separate Decisions API. Confirm availability and quota before
   comparing the two interfaces. The Responses API router comparison
   found similar median routing time for GPT-5.6 Luna and nano, and
   slower median routing for GPT-6 Luna. The Decisions API and lower
   reasoning effort are still untested.
   [Compact router evidence](evidence.md#full-catalog-versus-compact-gpt-nano-routing)
   · [Azure model catalog](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure?view=foundry)
   · [Azure Decisions API](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/decisions)
3. **Tune extraction one variable at a time.** Measure prompt size and
   reasoning/output tokens before reducing the budget or effort. Measure
   cached versus uncached requests once the stable per-dashboard
   instructions and schema have a reusable prefix. Validate that gains
   survive fresh paraphrases, large catalogs and multiple runs.
   [Azure performance guidance](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/latency)
   · [Azure prompt caching](https://learn.microsoft.com/azure/foundry/openai/how-to/prompt-caching)
4. **Use the approved serving path for the business data.** Measure it
   independently. Execute authorized counts, paging and aggregates in
   the serving layer. Where practical, fetch one dashboard snapshot for
   a filter change so each widget does not pay a separate round trip.
   Acknowledging the request can make the chat feel responsive while
   inference and data access are still running.

## Add filters through dashboard metadata

Give each dashboard a versioned catalog of fields and operations. Each
field declares a stable ID, a description, a type, allowed operators,
how its values are resolved, and an allowlisted mapping to the approved
data-serving interface. Generate the extraction schema and tool context
from this catalog. Keep known values with small cardinality in the
catalog and use an authorized lookup for large dictionaries. Keep the
previous count's effective filters separate from the current dashboard
state so read-only questions can refine either scope.

The model returns field IDs, operators, and typed values. A common
executor validates them, enforces access, and invokes parameterized data
queries. Chat and UI actions use the same validation and query semantics.
This lets a dashboard add fields using supported types and operators
through catalog changes. A genuinely new operator or serving interface
may still need an implementation. No filter requires a regex covering
the ways users might phrase its name.

For an initial integration, use one business dashboard, one filter,
one chart and one read-only follow-up with the existing assistant and
approved data interface. Measure that end to end before deciding whether
to split services or change inference paths.


## Lower-priority UI backlog

- Prototype server-sent events (SSE) to expose progress from the
  server. Evaluate a small chat status for interpreting a request and
  a syncing status while refreshing the dashboard. Measure time to
  acknowledgement and time to the completed result separately.

## A stronger model in one call

One model call can classify the turn and return the complete typed plan.
The API still validates the plan and performs data access. Compare this
against always routing before extracting. Time per completed turn is
what matters. A single request can take longer than either of two
sequential requests and still finish sooner than their combined time.

Start with GPT-6 Luna in one call, using the same deployment as the
router experiment. GPT-6.1 Terra is a stronger candidate for the same
schema. Its exact model version and available Global Standard quota were
confirmed on the existing Central US Foundry account. As of the pricing
reference, short-context Global Standard lists Terra at USD 1 per
million input tokens and USD 5 per million output tokens. GPT-6 Luna
is USD 0.10 and USD 0.50 respectively. Rate estimates exclude cache
discounts and actual billing can vary. [Azure Terra pricing](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/gpt-6-1-terra-now-generally-available-in-microsoft-foundry-build-agents-that-see/4567769)
· [Azure Luna pricing](https://azure.microsoft.com/en-us/blog/gpt-6-astra-sol-and-luna-for-production-agents-in-microsoft-foundry/)
· [Structured output support](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/reasoning)

Use paired fixed-input cases to compare interpretation and timing, plus
complete conversations to measure the consequences of a wrong turn.
Use the same strict output schema and executor, retain typed intent
boundaries, and record an independently written holdout. Compare
accuracy and wrong edits first, successful turn p50/p95 second, and
estimated cost per correct turn third. Measure timeout and invalid-plan
rates alongside the successful timings.

In the 17-trial screen, one-call GPT-5.6 Luna and GPT-6 Luna both
finished 17/17 exact with zero wrong edits. GPT-5.6 Luna had the lowest
median inference latency at 1.47 seconds. GPT-6 Luna cost about half
as much in estimated model tokens. The two-call nano control scored
13/17 in that run and 17/17 in the router run. The single-call result
needs a broader replay and a fresh blind holdout before adoption.
[Single-call screening results](evidence.md#single-call-luna-screening)

The full paired run extended the screen to 105 trials per path. On the
original attempts, one-call GPT-5.6 Luna scored 91/105 versus 93/105 for
two-call GPT-5.4-nano, with one wrong edit each. Median inference was
1.72 seconds versus 2.83 seconds. Luna was throttled eight times. A
separate fixed-input retry recovered seven exact outcomes, and both
paths still missed the rollout gate. The smaller screen's perfect
accuracy did not carry over to the broader cases.
[Full evaluation and retry findings](evidence.md#full-single-call-gpt-56-luna-evaluation)

A focused follow-up removed unavailable previous-count scope from the
Luna schema and tested it on 38 trials per path. Read-only accuracy
rose from 16/19 to 18/19, with roughly the same 1.84-second median
inference. Both Luna variants still went in the wrong direction on
two repeats of a previous-page request. The new blind chats passed
16/16 in all paths. The candidate missed the focused gate and was
not sent to a full rerun. [Focused results](evidence.md#focused-luna-count-scope-and-paging-results)

The explicit relative-page experiment scored 27/30 versus 30/30 for
the existing actions. All three errors were forward moves on the same
previous-page follow-up. The existing actions were correct on those
three repeats in this run, though they had failed two in the prior
run. Both paths passed all 16 independent trials. The candidate missed
the focused gate, and the full rerun was skipped.
[Explicit paging evidence](evidence.md#explicit-relative-paging-results)
