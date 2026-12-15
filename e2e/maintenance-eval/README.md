# Fleet maintenance evaluation

The Fleet evaluator records accuracy, wrong actions, and latency in a local MLflow experiment. It checks each synthetic turn against expected filters, sort, page, row order, selected details, or ordered answer references. It also checks that read-only and ambiguous requests preserve the current view. The tuning, original holdout, and independently authored fresh cases live in `cases.jsonl`. Choose the verification split to replay the holdout and fresh cases together.

Run the offline replay from the repository root with .NET 10, Python 3.12, and uv.

```sh
dotnet build backend-dotnet-tests
uv --project e2e/maintenance-eval sync --locked
uv --project e2e/maintenance-eval run --no-sync python e2e/maintenance-eval/run.py \
  --stub 'dotnet backend-dotnet-tests/bin/Debug/net10.0/DashboardPort.DecisionChecks.dll --fleet-plan-stdio' \
  --repeats 3 --output /tmp/fleet-eval
```

Offline replay checks the C# plan contract and execution using recorded synthetic plans. The **Fleet model evaluation** workflow runs the same assertions on live responses from the configured model through the C# API. Choose the holdout split to measure performance on those cases separately. Critical conversations run three times in the holdout and once when all suites are selected. The live runner spaces calls 12 seconds apart within the existing cap. The workflow caps all inference attempts, including retries, at 60 for the full selection. The inference timing excludes the evaluator's pacing and backoff. Its report includes model request and dashboard query timing, token usage when provided, and a cost estimate when the deployment's rates are configured.

`scores.json` contains case IDs, outcomes, and metrics. The local output directory also contains the SQLite MLflow experiment. The workflows upload the scores only. The dedicated synthetic runner can include the decoded plan target and operation names for debugging. The pilot does not emit those diagnostics. Use synthetic inputs for both modes.

## Independent holdout

The independent suite freezes 26 conversations and 55 turns in `independent-cases.jsonl`. Two new agents wrote scenarios from a product brief without the code, prompts, existing cases, or scores. A third agent challenged the verdicts and added controls for ambiguous assignment scope, mixed writes and sorts, shop visibility, and references. The author IDs remain in the cases. We kept supported scenarios, mapped their expected effects to fixture IDs, and dropped scenarios that required unavailable operations or different fixture relationships.

The fixture clock is June 18, 2026 in the shop's local time zone. A job can have an overdue deadline and still be counted under the Blocked headline. The suite distinguishes a request for jobs marked overdue from one for all past-deadline jobs. Resets that should preserve sorting say so explicitly.

The checks compare committed view changes, detail and answer references, authorized candidates, and whether unsupported record changes left the view intact. Valid positive controls must apply the requested action. A refusal followed by an edit fails. Access guards check known synthetic disclosure markers and are reviewed separately for indirect disclosure. The reviewer sees synthetic replies without the candidate model, prompt template, or scores. Exact reply wording is not a pass condition in the independent suite.

Choose **independent** in Fleet model evaluation to run all 55 turns once under the existing 60-call cap. Keep the original holdout separate for before-and-after comparisons. Report per-family counts, the mandatory guard turns, inference failures, and wrong actions. Changes made after consulting this suite belong to tuning and need new independently authored cases for another blind verification.

The December 15 follow-up uses the unchanged `independent` split for the 55-turn comparison and `fresh-dec15` for a separate 15-turn holdout. A new blind author proposed 17 turns from the product contract. The fixture mapping starts the checklist-only follow-up with Alex Rivera's existing broad filter and omits the proposed unsupported checklist-sort scenario because Fleet supports that child deadline sort. The frozen new cases cover explicit shop scope, a positive authorized open after a denied request, assignee rescoping, pagination, record-edit refusal, and exact title lookup.
