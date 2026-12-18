# Fleet analytics verification guide

The implementation will use the existing local fixture, .NET 10, locked frontend and browser packages, and the MLflow runner. No Azure resource creation is necessary for the first slice.

## Local verification

From the repository root, build and run the C# and frontend checks, then the Fleet replay.

```sh
dotnet run --project backend-dotnet-tests
npm --prefix frontend run build
uv --project e2e/maintenance-eval sync --locked
uv --project e2e/maintenance-eval run --no-sync python e2e/maintenance-eval/run.py \
  --stub 'dotnet backend-dotnet-tests/bin/Debug/net10.0/DashboardPort.DecisionChecks.dll --fleet-plan-stdio' \
  --split fleet-analytics --output /tmp/fleet-analytics
```

The new replay split and assertions will be added during implementation. The existing `verify.yml` runs the required C#, frontend, and browser checks in CI.

## End-to-end demo

1. Attach Fleet maintenance. Navigate to page two and keep a filter active.
2. Ask “How many jobs match this view?” Compare the result with the full queue count. The page and filter remain.
3. Ask “And how many are overdue?” Then “Break those down by status.” Check the count, sum of groups and effective prior scope.
4. Ask “Across the whole shop, which owner has the most overdue jobs?” Check the ranking, ties and unchanged current dashboard.
5. Ask for a comparison against an inaccessible shop. Verify no inaccessible data and no dashboard mutation.
6. Open an authorized job from an existing supported reference. Check the deterministic Summary, close the panel, and confirm an earlier Undo remains available.

Include a hypothetical filter-count request, an explicit follow-up filter edit, and Undo. Run these flows in desktop Chromium and mobile WebKit with the fixture API and synthetic typed plans.

## Live verification

Run the new Fleet analytics split from the existing budget-capped GitHub workflow after the approved implementation is merged. Hold the feature-specific blind corpus apart from prompt tuning. Record exact counts, groups, order, scope, wrong actions, access guards, availability, inference and query p50/p95 and estimated token cost. Compare the existing frozen Fleet suites and use regular pilot deployment smoke. Do not send real prompts or data to evaluation artifacts.
