# Azure pilot cost and subscription eligibility

Reviewed on December 5, 2026 for one owner in Central US. All subscription
checks were read-only. The estimates below use USD public retail rates. Both
subscriptions returned EUR for their existing €10 budgets, including the
subscription named “USD Subscription.”

## Region and quota

| Check | Result |
| --- | --- |
| Central US resource support | Azure provider metadata lists Central US for Container Apps, Cosmos DB, and Container Registry in both subscriptions. |
| Container Apps capacity | `Microsoft.App` is unregistered in both subscriptions. The Central US usage endpoint reports zero of zero managed environments in both. Recheck after the deployment workflow registers the provider. Provisioning requires a positive environment quota and capacity for one Consumption replica. |
| Cosmos DB free tier | The account inventory in each subscription was empty. The one-account free-tier slot appears available in either subscription. Confirm eligibility again immediately before creating the account and opt in on creation. |
| Cosmos DB and registry registration | Both providers are registered on the existing eval subscription and unregistered on the newer subscription. |
| Foundry | The existing Central US Microsoft Decision 1.1 version 1 deployment is provisioned as Global Standard with 25 requests and 25,000 tokens per minute. The newer subscription has no listed Foundry account. A move to that subscription requires a fresh catalog and quota check. |

Central US keeps the app near its Cosmos database and the existing Foundry
endpoint. Global Standard inference can run outside the endpoint's region.
The current eval subscription is the reference for the costing below. The
subscription choice and USD billing setup remain deployment decisions.
[Container Apps quotas](https://learn.microsoft.com/azure/container-apps/quotas) ·
[Cosmos DB free tier](https://learn.microsoft.com/azure/cosmos-db/free-tier) ·
[Foundry quotas](https://learn.microsoft.com/azure/foundry/foundry-models/quotas-limits)

## Monthly estimate

Assumptions are 200 chat sends, up to 300 additional calls in an evaluation
month, 5,000 HTTP requests, 30 replica-hours, at most 0.1 GB of new application
logs and 1 GB of outbound transfer. The image and retained revisions stay
inside the registry's included 10 GB. The two Cosmos containers share a
single database with 400 provisioned RU/s and use less than 1 GB together.

| Component | Estimate in a 31-day month |
| --- | ---: |
| ACR Basic at $0.1666 per day | $5.1646 |
| Container Apps at 0.25 vCPU and 0.5 GiB, with zero minimum and one maximum replica. Thirty hours use 27,000 vCPU-seconds and 54,000 GiB-seconds. The estimate assumes sufficient subscription free grants. | $0 |
| Single-region Cosmos DB with free tier. The 400 RU/s and storage stay within the account's 1,000 RU/s and 25 GB grants. | $0 |
| Analytics logs and public egress within the applicable free allowances | $0 |
| Decision at $0.042 per million combined tokens and a planning allowance of 500 tokens per call for up to 500 calls | $0.0105 |
| **Total for the Decision evaluation month** | **$5.18** |

The paced Decision run reported 13,718 combined tokens across 39 requests,
about 352 per request. The 500-token planning figure leaves room for more
context. If the 300 evaluation calls instead use the structured baseline
with a conservative 20,000 input and 2,000 output tokens each, those calls
cost up to $1.95. With Decision serving 200 chat sends, the month comes to
**$7.12** before tax. Pricing assumes no other workloads consume the free
grants. At the Central US public rate of $0.008 per 100 RU/s-hour, 400 RU/s
without the Cosmos discount alone adds $23.81 in a 31-day month. That
configuration fails the US$10 gate.
[Model usage evidence](model-eval.md#estimated-token-cost) ·
[Azure Retail Prices API](https://learn.microsoft.com/rest/api/cost-management/retail-prices/azure-retail-prices) ·
[ACR pricing](https://azure.microsoft.com/pricing/details/container-registry/) ·
[Container Apps pricing](https://azure.microsoft.com/pricing/details/container-apps/) ·
[Azure Monitor pricing](https://azure.microsoft.com/pricing/details/monitor/) ·
[Bandwidth pricing](https://azure.microsoft.com/pricing/details/bandwidth/)

## Release gate and ongoing review

The modeled configuration meets the **US$10/month** gate. Deployment still
needs an enabled subscription with a confirmed Container Apps quota, Cosmos
free-tier slot, available grants, and model access. Confirm the billing
currency, budget alerts and month-to-date spend on the chosen subscription
before deployment. The current €10 alerts notify at the configured threshold.
Azure can continue charging after an alert.

In Azure Portal, use **Cost Management → Cost analysis** at subscription
scope. Select **Actual cost** for the current month and group by resource
group, then service or resource. Check the pilot and eval groups together
and include subscription-level or separately billed registry, logging,
Foundry and transfer charges. Review spend and forecast weekly and after
live evaluations. Recalculate when usage or the billing currency changes.
Pause promotion if the revised pilot plus eval estimate exceeds US$10.
[Azure Cost Analysis](https://learn.microsoft.com/azure/cost-management-billing/costs/customize-cost-analysis-views) ·
[Azure budgets](https://learn.microsoft.com/azure/cost-management-billing/costs/tutorial-acm-create-budgets)
