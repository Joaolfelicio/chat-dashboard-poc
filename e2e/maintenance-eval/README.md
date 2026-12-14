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
