# v0.1 model evaluation

**Status** — Offline verification passed. Live Foundry comparison and model selection
are pending a U.S.-billed subscription, its $10 monthly budget, and final preflight verification.
No inference calls were made.

## Frozen protocol

The [v0.1 fixture](../../../fixtures/evals/v0.1.json) contains 36 cases, including
17 critical cases. Its scenarios cover supported filters, sort, paging, trend controls,
trip details, ordered and atomic compound requests, and unsupported or invalid requests.
The deterministic scorer checks exact arguments and operation order. An expected rejection
passes only when the proposed operations match its label and a dashboard data or trip
read rejects the transaction. It leaves the view unchanged. Timeouts and errors count as failures.

Run both candidates on the same fixture revision. Treat the first provider request as a
fresh-client sample and exclude it and two warm-ups from the correctness suite. For the
separate browser benchmark, measure one first prompt, two warm-ups, and 20 warm prompts
on one workstation and connection. Report median and nearest-rank p95, model and data
fetch time, and the remaining response-to-DOM-commit time. Record failures separately.
A fresh client does not establish that Azure's infrastructure was cold.

## Offline evidence

| Run | Result |
| --- | --- |
| Deterministic stub, fixture v0.1 | 36/36 correct, 17/17 critical, 6/6 clarifications, zero unintended operations, errors or timeouts. |
| Loopback Chromium timing check, stub | 20/20 measured prompts committed. Warm Send-to-commit p50 19.1 ms and p95 20.3 ms. One separate fresh-client prompt committed. These measurements verify the timing harness. |

Run the [local verification and live protocol](../quickstart.md) to regenerate the
reports. A live candidate must reach 90% overall and pass every critical case. Its full
warm browser run must pass the 4-second p95 ceiling, with 2.5 seconds as the target.

## Preflight estimate

The initial Azure sign-in found two enabled subscriptions billed in EUR. The PoC
requires a USD-billed scope and a verified $10 monthly Azure Budget before resources
are provisioned. Azure budgets send alerts and totals can arrive with a delay.
Limit live evaluation calls through the runner and check actual charges separately.

Central US Global Standard is the provisional pricing basis. December 4, 2026 USD
retail meters returned these rates:

| Candidate | Public retail meter | Rate per 1M tokens |
| --- | --- | --- |
| Microsoft-Decision-1.1 | `Decision 1.1 Gl 1M Tokens` | $0.042 on the single token meter |
| gpt-5.4-nano | `5.4 nano Inp Gl 1M Tokens`, `5.4 nano Opt Gl 1M Tokens` | $0.20 input and $1.25 output |

Rates are from the [Azure Retail Prices API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices).
Check the selected region and SKU against the [model availability catalog](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability)
and check the subscription's actual capacity and negotiated meters before enabling a run.

At 39 scorer calls and 23 browser calls for each candidate, the planned first comparison
uses at most 124 calls. A planning allowance of 20,000 input and 2,000 output tokens per
call projects about **$0.46** total for that comparison using the rates above. Pricing
all 300 eval calls and 200 pilot sends in the planning inputs at the more expensive
candidate gives **$3.25** for inference under the same allowance. These are estimates.
Verify the actual subscription, fixed charges, logging and other services, and available
budget before provisioning or making calls. Compute actual model cost from observed usage
and the verified billing meters after the run.

Submit synthetic inputs only. The structured adapter disables provider-side response
storage with `store: false`. Review the selected Azure model, monitoring and data residency
policies in the [Foundry data privacy terms](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/openai/data-privacy).
Use scoped Entra inference rights for both the OIDC workflow and the loopback test.

## Live results and decision

| Candidate | Access and quota | Correctness, critical cases, unintended operations and clarification | Cost and browser timing |
| --- | --- | --- | --- |
| Microsoft-Decision-1.1 | Pending USD subscription and quota checks | Pending live run | Pending live run |
| gpt-5.4-nano | Pending USD subscription and quota checks | Pending live run | Pending live run |

Model selection remains open.
