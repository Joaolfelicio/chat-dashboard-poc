# Feature specification — Model-first dashboard interpretation

The model receives the user's words, recent chat messages, current dashboard
state, and available filter definitions. Application code validates the
returned plan and owns data access and state changes.

## First experiment

- Compare Decision 1.1 and a single structured-output call on the same 12
  prompts and four categorical fields. Cover follow-ups, clear operations,
  negation, natural phrasing, typos, and ambiguous or unrelated requests.
- Build the model contracts from the same filter catalog. Populate station
  choices from fixture data. Send no regex-derived text, parser proposal, or
  expected answer to either model. Evaluate without falling back to the parser.
- Extend the structured model's catalog for four additional prompts covering
  date ranges, duration, and free text. Verify that a newly declared field
  expands the generated schema and uses the same validation path. Use a single
  keep, set, or clear operation per field in structured output.
- Run a separate six-case structured-output holdout for spelling, paraphrases,
  negation, and cases where the user needs to clarify the station.
- Translate validated output into an exact patch. Preserve unrelated filters,
  reset pagination only on a change, and reject invalid values or conflicting
  edits before making any change.
- Separate model interpretation errors, unintended changes, and provider
  failures. Record p50, p95, token counts and estimated token cost.
- Run the experiment independently from the C# API and Azure pilot traffic.
  Reproduce it in GitHub Actions with the existing federated identity and
  at most 34 model requests per comparison.

The comparison gate requires at least 90% exact outcomes, every critical
case, and zero unintended changes. A passing experiment is evidence for a
C# implementation, with separate coverage required for read-only answers,
general chat, sorting, and compound actions. Keep this fixture frozen when
tuning the model and use a fresh set of prompts for the next gate.

## Proposed integration

Keep filter name, description, accepted type, and any selectable values in a
C# catalog alongside domain validation. Generate the model contract from this
catalog. A new filter still needs its own query semantics and UI when relevant.
The interpreter should be able to use it with a catalog entry and a test,
without adding a grammar for how the user describes that filter.

Use a single structured-output call as the initial integration candidate.
Consider Decision as a routing optimization if a later evaluation shows that
it reliably handles a substantial group of requests on its own. Keep the
structured plan and the code that executes it independent of that decision.
The contract shape follows the [Azure structured output guidance](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/structured-outputs).
Decision's capabilities and limits are described in the [Azure Decision guide](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision).

## Reproduce

Run `node --test e2e/inference/filter-decisions.test.mjs` for offline checks.
For live results on a protected revision, select `model-first-filters` in
**Actions → Foundry model evaluation** on `main` and confirm the budget
preflight. Each model's artifact contains the exact revision and per-case
outcomes. An unmet quality gate fails its job and still uploads the report.

## Expanded filter coverage

The generated corpus has 252 cases, including 180 categorical cases that
both models can interpret. The examples vary station role, route reversal,
weekday and weekend categories, typos, paraphrases, dates, duration units,
literal search, clearing, stale context, and reads that should never mutate
the view. Labels come from the scenario being generated. They are excluded
from model input.

Required CI runs every labelled plan through validation and checks the
applied state. Those 252 deterministic checks exercise execution after a
plan is known. They do not measure language understanding.

For live language coverage, choose `model-first-filter-coverage` in the
Foundry evaluation workflow. It deterministically samples 96 categorical
prompts across capabilities and sends the same 96 to each model. The
structured job also receives 32 sampled date, numeric, text, or day-category
cases. Live reports preserve the prompt, initial state, proposed edits,
expected result, and quality and latency by capability. The smaller frozen
suite remains separately available for follow-up tests and spot checks.

## Decision-first routing experiment

The hybrid asks Decision for a route and categorical field choices in one
request. It can commit a validated bounded edit, ask for clarification,
decline an operation outside the filter slice, or hand off to a model
that extracts dates, durations, and literal search values. The second
model receives the original user request, dashboard state, and complete
catalog. During a handoff the app discards initial categorical choices
and validates the complete structured plan as a single operation.

The 39 paired cases exercise 14 bounded requests, 13 extraction requests,
6 clarification requests, and 6 out-of-scope or read-only requests. They
include mixed categorical and numeric edits, reversals, existing filters and
no-ops, station typos, ambiguity, and a literal search containing a command.
A read-only question remains outside this filter-only experiment and should
preserve the view. The experiment does not score answering that question.

Select `model-first-hybrid` in the Foundry workflow. The direct model
receives every request. Decision alone and the hybrid use the same
initial response. The Decision-only baseline reports an unsupported result
for a handoff rather than calling the second model. This controls for
variation in the first response when measuring the value of handoff.
Reports preserve per-case route and final outcome, unintended changes,
critical cases, end-to-end inference timing, calls, and estimated cost per
successful request. Inference timing includes both model calls on handoffs
and excludes pacing, dashboard fetch, and rendering. The quality gate is
reported separately from the completion of the experiment.

## Binary router and messy conversations

The second experiment compares direct GPT structured output with a narrow
Decision short circuit. Decision can complete a request only when it
produces a validated plan made entirely of categorical sets. A requested
clear, failed categorical choice, unclear request, unspecified field, or
any operation that needs dates, numeric extraction, sorting, paging,
charts, or trip details goes to the same GPT deployment used by the direct
baseline. The delegated call starts from the original context and uses
the same output contract as direct GPT.

Eight synthetic conversations run three to four turns each, with
shorthand, typos, date corrections, no-ops, compound actions, and read-only
guards. Each path advances its own dashboard state using the first
attempt, so earlier mistakes can carry forward. Every critical or guard
turn gets three trials on that path's exact pre-turn snapshot. The two
replays never advance the state. Exact trajectory results and
turn-local correctness are reported separately.

The fixture executor resolves numbered and relative pages, sorting,
chart changes, trip IDs, and unique trip lookups. It uses synthetic trip
data and applies ordered steps atomically. It is a focused eval
executor, separate from the production C# endpoints. Reports include
first-pass results, complete conversations, unintended changes,
critical case stability, routing accuracy, end-to-end inference p95,
handoff rate, and estimated cost per successful turn.

Run this suite with `model-first-conversations` in the Foundry workflow.
Neither experimental path changes pilot traffic.

## Typed intent contract

This direct-GPT experiment validates three result types before executing
anything: a read-only count, an ordered edit, or clarification. Read-only
counts can use the current view or all trips with temporary overrides.
No read-only plan can contain an edit list. Edits contain only requested
set, clear, or dashboard action operations. An unresolved value causes
clarification for the whole edit.

Quoted values are held separately and replaced with request-local
references before the prompt reaches GPT. The app resolves a reference
for a search value or known categorical filter. Historical quoted values
are also masked and their references are unavailable to the latest turn.
The model still interprets what to do with the opaque value. This is an
eval implementation, independent of the C# pilot.

The replay keeps the 30 original turns and three trials per critical turn.
The Market count case advances to its newly supported read-only result.
Four fresh three-turn conversations cover explicit counts, compound search
and chart edits, no-op preservation, and unknown values that are clarified
in a later turn.

To see the exact model instructions, schema, and synthetic input without
an Azure call:

```sh
node e2e/inference/score-intents.mjs --show-request literal-compound
node e2e/inference/score-intents.mjs --show-request read-then-edit
```

The live GitHub entry point is **Foundry model evaluation** with suite
`model-first-intents`. The quality gate remains at least 90% exact
outcomes, all critical trials correct, and zero unintended edits.

## Messy follow-up suite for GPT nano

Run `model-first-messy-follow-ups` in the Foundry model evaluation
workflow. This suite keeps the v1 typed contract and the existing
structured-output GPT nano deployment. It adds ten four-turn
conversations and repeats each final guard turn three times in total
for up to 60 calls. It runs independently of the original 58-trial suite.

The cases cover trip corrections, ambiguous lookups, literal search and
chart carryover, keeping an existing duration or route filter after a
correction, relative paging after a sort, and counts with temporary
overrides. Earlier user turns and the current dashboard are supplied as
context. Assistant replies are not replayed in this suite. The evaluator
checks exact state, turn-local correctness and unintended changes.

To preview the synthetic request offline, run:

```sh
node e2e/inference/score-intents.mjs --messy-follow-ups --show-request correct-open-trip
```

## Nano follow-up contract

The `model-first-follow-up-contract` workflow uses the same GPT nano
deployment. It replays all 60 messy follow-up trials and adds 20 trials
across four fresh conversations. Each final guard runs three times.

The experimental schema returns `trip_lookup` with an ID or with an exact
departure, arrival, and duration. This result can open a unique trip or
request clarification while preserving the dashboard inputs and currently
open trip. Edits use explicit `next_page` and `previous_page` actions. A
specific page number remains a separate action. The executor resolves
relative paging after any preceding sort or filter in the same plan.

Each subsequent turn receives the observed assistant reply and dashboard
from the first trial of the preceding turn. The evaluator renders replies
from the actual outcomes and never feeds gold labels into the transcript.
These are simulated replies and may differ from production phrasing. The
existing quality gate is unchanged. The report identifies recovery edits
separately so readers can interpret the raw turn-local edit flags.

```sh
node e2e/inference/score-intents.mjs --follow-up-contract --show-request clarify-then-open
```

## Single-call versus two-stage GPT nano

The `model-first-nano-intent-routing` workflow compares the existing
full-schema request with a GPT nano classification call followed by
GPT nano extraction. The classifier returns only an intent label.
Extraction is limited to that intent, with clarification available
for unresolved values. The executor checks the returned intent before
applying the existing validation. A wrong routing decision can still
result in a wrong edit.

The comparison replays 23 trials from four earlier conversations and
adds 30 trials from six fresh conversations. The fresh prompts share
opening turns in pairs, then diverge on a count versus a station edit,
a trip lookup versus a duration filter, or a hypothetical count versus
an arrival filter. Each arm starts from the same initial state and
advances its own dashboard and transcript from its first trials.
Both arms use the same nano deployment and call pacing, with a maximum
of 159 calls in total.

The report separates exact and turn-local scores, read-only success,
wrong edits and recovery, classifier accuracy, inference latency
excluding pacing, call count, and estimated token cost when available.
The eval does not change the deployed assistant.

```sh
node e2e/inference/score-intents.mjs --compare-routing --show-request station-count-contrast
```

## Structured previous count context

The `model-first-nano-previous-count` workflow reruns all 53 paired
routing trials and adds 20 trials covering clearing a temporary filter,
using the dashboard view, refining a count after a dashboard edit,
starting a new conversation, and replacing the previous count.

The full-schema request and the routed extraction request receive the
effective filters of the most recent successful count in the same
conversation. The first-stage router request is unchanged. Count plans
can choose `previous_count`, `current_view`, or `all_trips` and apply
sparse set or clear overrides. An unavailable previous count requests
clarification. Count execution preserves dashboard state and records its
effective filters for the next turn. The evaluator checks both the
count and the effective filters, so coincidental counts do not pass.

The workflow uses the same deployed GPT nano model in both arms. It
allows up to 219 model calls for 73 paired trials and preserves the
previous 53-trial comparison workflow for reproduction.

```sh
node e2e/inference/score-intents.mjs --previous-count-context --show-request previous-count-in-new-chat
```

## Selective dashboard edit verification

The `model-first-nano-selective-verification` workflow reruns the same
73 previous-count trials per arm. Both paths use the same nano deployment,
structured count context, and intent router. The always-two-call arm
routes before extracting. The selective arm extracts a full plan first,
then calls the intent router only for a nonempty edit proposal. The
router sees the usual dashboard and transcript without the proposed
plan. If it disagrees, the assistant asks for clarification and preserves
the dashboard. A verification failure also prevents execution. The
experiment does not add a third model call.

The report compares exact and turn-local results, wrong edits, request
counts, vetoes, and inference p95 overall and on expected read-only
turns. The upper bound is 292 model calls. The pilot path is separate.

## Compact GPT nano router

The `model-first-nano-compact-router` workflow compares two GPT nano
calls per turn in both arms. The compact arm removes the filter catalog
from the router request. The prompt instructions, schema, reasoning
settings, dialogue and dashboard state stay the same. Extraction still
receives the full catalog and structured previous count context.

Both arms run all 73 previous-count trials plus 15 trials on fresh
follow-ups covering hypothetical counts, a switch from trip lookup to
edit, and a clarification with an unavailable station. The comparison
allows up to 352 requests. It reports exact results, wrong edits,
critical results, and p50/p95 for routing, extraction and their
combined inference time. Provider timing excludes request pacing,
data access, and rendering.

```sh
node e2e/inference/score-intents.mjs --compare-compact-router --show-request router-lookup-to-edit
```

The separate `model-first-nano-blind-router` workflow runs the same
router comparison on four conversations authored and labeled before an
independent reviewer saw cases, prompts, code, deployment, or results.
The exact-lookup duration was checked against the fixture before running.
There are nine distinct turns and 17 trials per arm after repeats.
Report those results separately from both the original cases and the 15
trials authored alongside the implementation. Outcome scoring currently
checks whether clarification occurred and preserves state. Read the
clarification text separately to assess whether it actually helps.

## Foundry Luna router comparison

The `model-first-luna-routers` workflow compares the full-catalog
GPT-5.4-nano router with GPT-6 Luna and GPT-5.6 Luna using the same
strict Responses API route request. Each arm still uses the existing
nano extraction deployment and count context. The first comparison
reuses the frozen 17-trial independent holdout as a bounded screening
run. The workflow rotates arm order by conversation, caps the run at
102 provider calls, and reports routing accuracy, exact outcomes,
wrong edits, and stage p50/p95. Test a new independent holdout before
adopting a candidate.

The workflow uses the existing Foundry endpoint and identity. It needs
the verified Luna deployment names in `LUNA6_ROUTER_DEPLOYMENT` and
`LUNA56_ROUTER_DEPLOYMENT`. Set each corresponding input and output
price variable if reporting token cost. Confirm quota and request
routing availability for the configured resource before dispatch.

The `model-first-luna-single-call` workflow reuses both deployed Luna
models and the frozen 17-trial screening set. GPT-6 Luna and GPT-5.6
Luna each receive the full typed extraction request as one call.
The control still classifies and extracts with two nano calls. The
same schema, data fixture, and read-only state assertions apply. No
new deployment is needed. The total cap is 68 requests. Use a fresh
independent holdout before promoting any candidate from this screen.

The `model-first-gpt56-luna-full` workflow compares one-call GPT-5.6
Luna with the two-call GPT-5.4-nano control. Each arm replays the 88
trials from the full-catalog router comparison and the separate 17
independently authored trials, for 105 per arm and up to 315 model
calls. The independently authored group is reported separately.
Both paths use the same typed plan contract, fixtures, conversational
state, reasoning effort, and limit of 1,200 output tokens per request.
Neither path is promoted by this workflow.

## Focused Luna count scope and paging

The `model-first-gpt56-luna-focus` workflow compares the two-call nano
control with single-call GPT-5.6 Luna in two configurations. The
candidate removes the `previous_count` scope from the schema when
there has been no successful count in that chat. The baseline
offers it unconditionally. Both Luna paths use identical prompts,
reasoning effort, and paging contracts.

The suite runs 22 regression trials and 16 blind trials per arm.
The blind reviewer fixed four conversations and their labels before
seeing prompts, models, or results. The comparison caps inference
at 152 calls with at least 20 seconds between Luna requests, shared
across both Luna configurations. Report provider and semantic
failures separately. Only expand the candidate to the full suite
if it meets the focused quality gate.

## Explicit paging direction

The `model-first-gpt56-luna-paging` workflow runs both single-call Luna
paging contracts against the same 30 trials per path. The candidate
replaces next and previous page steps with one `relative_page` step
whose direction is `forward` or `backward`. The same executor applies
the direction after preceding sort or filter operations. Both paths
use the restricted count scope, previous-count context, and reasoning
settings from the focused count experiment.

The benchmark includes 14 replay trials and 16 blind trials on four
independently authored paging dialogues. It paces Luna requests at least
20 seconds apart, and uses at most 60 calls. If the candidate meets the
focused quality gate, the separate `model-first-gpt56-luna-paging-full`
workflow can replay the 105-trial full suite for the candidate only,
with the same pacing and a 105-call cap. Neither workflow deploys it.

## Opt-in C# integration

The local C# API selects the one-call structured path when
`ASSISTANT_PROVIDER=structured`. The rollout gate still applies to pilot
promotion. Keep the production pilot on its current interpreter while
the structured path gets an API-level smoke run and broader feature
coverage.

The C# assistant builds a strict plan schema from the bike-share filter
catalog and calls the configured Foundry Responses deployment. It
applies validated, ordered edits through the UI's existing action
contract. Same-value filters and sorts preserve pagination. Read-only
counts use the same filter implementation as the dashboard and return
their effective filters for the next turn. The browser keeps those
filters in the corresponding chat's session state. Exact trip lookups
resolve against the fixture and require a unique match. Malformed plans
and provider failures return an error without issuing dashboard actions.

The opted-in path covers edits, counts, explicit trip IDs, exact
route-and-duration lookups, and clarification. Rankings, comparisons,
and other legacy capabilities need separate evaluation before a pilot
cutover. The live CLI eval remains separate from this API implementation.

Run `dotnet run --project backend-dotnet-tests` for offline provider and
plan execution checks. The `dotnet-structured` suite in **Foundry model
evaluation** uses the existing GitHub federated identity and runs at most
eight requests against a fixture-backed C# API on the runner. It records
per-case results, token use, and any incidental dashboard edits on count
requests. The smoke run checks API and provider health. Use the accuracy
results as evidence for the next integration decision.

## Structured rankings, comparisons, and trip follow-ups

The opt-in C# interpreter accepts read-only duration rankings (one to
eight trips) and counts for two groups of a catalog field. Comparing
counts replaces the grouping filter for each group and keeps unrelated
criteria. Day comparisons replace both day filters. Ranking ties are
listed by trip ID. Rankings and comparisons never emit dashboard edits.

Trip opening accepts an ID, a position in the latest ranked list, the
last opened trip, or a scoped search with filter overrides, an optional
exact duration, and an optional shortest or longest selection. The
executor checks the data and asks for clarification if there is no
match, more than one exact match, or a tie for the requested extremum.
Luna selects the operation and its arguments from the schema. The C#
executor computes counts, ranks, and trip IDs from fixture data.

Run `dotnet-structured-analytics` in **Foundry model evaluation** for
five four-turn conversations with 24 trials in total. The runner uses
observed replies and ranked trip IDs for subsequent turns. Repeats run
against the same incoming state and only the first trial advances the
chat. The report includes exact outcomes, wrong actions, API errors,
latency, and token usage. The existing `dotnet-structured` suite covers
the earlier C# capabilities. Both suites run on the GitHub runner
against synthetic data.

Run `dotnet-structured-blind` for the independent four-conversation,
16-turn holdout. Its author saw the synthetic dataset and the supported
capabilities. The author had no access to the implementation, prompt,
earlier eval cases, or scores. The grader checks the expected result
and any unintended actions.

Run `dotnet-structured-replay` for the same 105 labeled trials as the
earlier one-call Luna comparison. The C# API receives the browser's
four-message history, structured count context, and current dashboard
state. The scorer applies returned actions using the browser reducer
and compares them with the expected states and answers from the
existing fixture. Generated dashboard confirmations approximate the
browser replies. Only each turn's first trial advances the conversation.
Report exact results, read-only and critical results, wrong actions,
API errors, interpretation p50 and p95, and measured token cost.

## Streamed assistant replies and progress

The browser requests SSE from the existing assistant endpoint. The C# API
sends an immediate interpreting event and uses the same single Luna request.
Plain clarification text can arrive as model text deltas. Dashboard plans
stay internal until fully validated. Data-backed answers stream verified
text in logical parts after execution. Dashboard confirmations use the
completed update. JSON callers can continue using the same endpoint.

The chat shows a loader before any reply text and switches to dashboard
syncing when it applies a validated action. Response details show the
client's interpretation and sync durations, the first server feedback,
and token usage when Foundry supplies it. The browser benchmark separately
measures the visible update. An interrupted stream discards provisional
text and leaves the dashboard intact.

Run `dotnet-structured-stream` in **Foundry model evaluation** to exercise
the API with live Luna streaming. CI also checks partial text, progress
states, and dashboard sync in Chromium and WebKit without an Azure login.
