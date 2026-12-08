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
