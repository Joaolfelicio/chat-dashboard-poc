# Assistant evaluations

| Suite | Purpose | Cases | Evidence |
| --- | --- | ---: | --- |
| v0.1 baseline | Check exact actions, validation, and the demo flows. PR CI runs the local stub. | 36, including 17 critical | [Model comparison](evidence/model-eval.md) |
| Decision holdout v1 | Check unfamiliar wording, follow-ups, and changes that should be declined. Use it as a regression suite after seeing the results. | 34, including 13 critical | [First holdout run](evidence/decision-holdout.md) |
| Decision phrasing v1 | Check fresh prompts after adding natural sorting, relative pagination, and quoted searches. | 32, including 14 critical | [Phrasing follow-up](evidence/decision-phrasing.md) |
| Decision context v1 | Check ordinal paging, duration direction, and trip references grounded in the current chat. | 30, including 14 critical | [Context follow-up](evidence/decision-context.md) |
| Follow-up filter probe | Check the active view, exact filter patches, and a reference to an earlier turn. | 10 | [Named-day follow-ups](evidence/weekday-follow-ups.md) |
| Blind first-time-user probe | Run six independently authored chat sequences without adapting the prompts to the implementation. | 18 turns | [Exploratory findings](evidence/blind-follow-ups.md) |
| Read-only answers | Score current and separate scope, counts, ranked trip references, and unchanged dashboard state. | 10 prompts | [Read-only answers probe](evidence/read-only-answers.md) |
| Product regression v1 | Check current behavior across dashboard actions, read-only answers, trip details, and no-change safeguards. | 32, including 20 critical | [Pagination and product regression](evidence/pagination-regression.md) |
| Filter wording v1 | Check exact changes across all eight filters, including aliases, follow-ups, clears, and invalid values. PR CI runs the local stub. | 62, including 35 critical | [Filter wording and typos](evidence/filter-wording.md) |
| C# Decision v1 | Check typed interpretation, response source, and local safeguards through the fixture-backed HTTP API. | 14, including 12 critical | [C# Decision evidence](../006-dotnet-decision/evidence.md) |
| Model-first filters v1 | Compare live Decision and structured interpretation using user text, dashboard state, and a filter catalog. | 12 shared, 4 extended, 6 holdout | [Model-first evidence](../010-model-first-inference/evidence.md) |
| Generated model-first filter coverage | Exercise all nine filter fields and score model interpretation by capability while separately checking state application. | 252 generated, 224 live calls per full comparison | [Coverage specification](../010-model-first-inference/spec.md#expanded-filter-coverage) |
| Decision-first routing | Compare bounded Decision, direct structured output, and Decision with a structured handoff on the same labelled inputs. | 39 paired prompts | [Routing specification](../010-model-first-inference/spec.md#decision-first-routing-experiment) |
| Messy multi-turn routing | Compare direct GPT with a Decision short circuit across stateful turns, ordered dashboard actions, and repeated guards. | 8 conversations, 30 turns, 46 paired trials | [Conversation specification](../010-model-first-inference/spec.md#binary-router-and-messy-conversations) |
| Typed intent contract | Verify read-only counts, quoted values, atomic edits, and state preservation through GPT. | 42 turns, 58 trials | [Typed intent specification](../010-model-first-inference/spec.md#typed-intent-contract) |
| Browser timing | Measure Send-to-commit for four dashboard operations in Chromium. Record a first prompt, two warm-ups, and 20 warm samples. | 23 prompts per run | [Browser results](evidence/model-eval.md#browser-timings) |

The scorer fixtures live in [`fixtures/evals`](../../fixtures/evals).
Each case supplies a prompt, a dashboard snapshot, an exact expected outcome,
and a critical flag. Some cases also provide chat history. Keep prior fixtures
and reports so that changes can be compared against the same expectations.
Some frozen cases expect the app to decline arrival filters because it had yet
to support them. Interpret those cases against the revision under evaluation.

## Run the scorers

From the repository root, run the credential-free PR gate:

```sh
ASSISTANT_PROVIDER=stub cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- --require-pass
ASSISTANT_PROVIDER=stub cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- --require-pass --product-regression
ASSISTANT_PROVIDER=stub cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- --require-pass --filter-wording
```

To run the Decision suites with GitHub's federated identity, open
**Actions → Foundry model evaluation**, choose `decision-follow-up`, `product-regression`, or `filter-wording`, and confirm
the reviewed preflight. Download the JSON reports and revision from the
`foundry-eval-decision` artifact.

To run one Decision suite locally, finish the [Foundry preflight](quickstart.md#foundry-preflight)
and configure the scoped Entra token, Decision endpoint, deployment, price,
and evaluation-month estimate. Run one suite at a time. A live run intentionally
pauses between calls and emits per-case JSON:

```sh
ASSISTANT_PROVIDER=decision FOUNDRY_MAX_REQUESTS=37 \
  cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- \
  --decision-holdout > /tmp/decision-holdout.json

ASSISTANT_PROVIDER=decision FOUNDRY_MAX_REQUESTS=35 \
  cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- \
  --decision-fresh > /tmp/decision-fresh.json

ASSISTANT_PROVIDER=decision FOUNDRY_MAX_REQUESTS=33 \
  cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- \
  --decision-context > /tmp/decision-context.json

ASSISTANT_PROVIDER=decision FOUNDRY_MAX_REQUESTS=65 \
  cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- \
  --filter-wording > /tmp/filter-wording.json
```

Use `--require-pass` to turn the correctness gate into an exit status.
A suite needs **at least 90% exact outcomes and every critical case passing**.
Track unintended operations separately. Use the [browser protocol](quickstart.md#browser-timings)
when measuring end-to-end latency. Scorer timings cover interpretation and validation.

Decision reports also record whether a case resolved locally and whether the
expected actions were among the offered choices when applicable. A miss has a
stage such as candidate generation, selection, application, local rule, or
provider. Count reports with token usage to measure observed model calls.
Report the suite and denominator alongside that fraction.

The [Decision tree](decision-tree.md) shows which steps the app handles locally,
what Decision chooses, and where the app validates and commits a dashboard change.

## Arrival filter smoke check

A live check against Decision 1.1 initially returned clarification for two of
four explicit station requests, despite being offered the expected filter.
The follow-up named the arrival-specific choices and described which station
role each choice applies. Decision selected the exact expected action on each
of the four prompts below, and the dashboard `QUERY` returned the fixture count.

| Prompt | Expected filter patch | Matching trips |
| --- | --- | ---: |
| Show trips that arrived at Union. | `destinationStation: union` | 161 |
| Show trips from Market to Union. | `station: market, destinationStation: union` | 32 |
| Show trips from Union to Market. | `station: union, destinationStation: market` | 28 |
| Clear the arrival station filter. | `destinationStation: null` | 156 |

The final request started with Union departures and Market arrivals active.
The other three started with an unfiltered dashboard. This smoke check covers
these prompts. Playwright separately checks the shared state between chat and
the direct dashboard controls in Chromium and WebKit.
