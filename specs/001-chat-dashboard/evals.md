# Assistant evaluations

| Suite | Purpose | Cases | Evidence |
| --- | --- | ---: | --- |
| v0.1 baseline | Check exact actions, validation, and the demo flows. PR CI runs the local stub. | 36, including 17 critical | [Model comparison](evidence/model-eval.md) |
| Decision holdout v1 | Check unfamiliar wording, follow-ups, and changes that should be declined. Use it as a regression suite after seeing the results. | 34, including 13 critical | [First holdout run](evidence/decision-holdout.md) |
| Decision phrasing v1 | Check fresh prompts after adding natural sorting, relative pagination, and quoted searches. | 32, including 14 critical | [Phrasing follow-up](evidence/decision-phrasing.md) |
| Browser timing | Measure Send-to-commit for four dashboard operations in Chromium. Record a first prompt, two warm-ups, and 20 warm samples. | 23 prompts per run | [Browser results](evidence/model-eval.md#browser-timings) |

The three scorer fixtures live in [`fixtures/evals`](../../fixtures/evals).
Each case supplies a prompt, a dashboard snapshot, an exact expected outcome,
and a critical flag. Some cases also provide chat history. Keep prior fixtures
and reports so that changes can be compared against the same expectations.

## Run the scorers

From the repository root, run the credential-free PR gate:

```sh
ASSISTANT_PROVIDER=stub cargo run --quiet --locked --manifest-path backend/Cargo.toml --bin eval -- --require-pass
```

To run both Decision suites with GitHub's federated identity, open
**Actions → Foundry model evaluation**, choose `decision-follow-up`, and confirm
the reviewed preflight. Download the JSON reports and revision from the
`foundry-eval-decision` artifact.

To run either Decision suite locally, finish the [Foundry preflight](quickstart.md#foundry-preflight)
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
```

Use `--require-pass` to turn the correctness gate into an exit status.
A suite needs **at least 90% exact outcomes and every critical case passing**.
Track unintended operations separately. Use the [browser protocol](quickstart.md#browser-timings)
when measuring end-to-end latency. Scorer timings cover interpretation and validation.

The [Decision tree](decision-tree.md) shows which steps the app handles locally,
what Decision chooses, and where the app validates and commits a dashboard change.
