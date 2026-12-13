# Planning decisions

## Two templates in one workspace

**Decision.** Reuse the picker, chat API, SSE transport, and dashboard QUERY route. Dispatch by template ID, with a distinct Fleet feature slice and strict template-specific input. Use a Fleet detail route for its different result type.

**Why.** This exercises how another dashboard fits an existing assistant while keeping the original Bike-share contract and tests intact.

**Alternative.** Separate app or service. Revisit when independent ownership or scaling calls for it.

## Cosmos and complete assignee lookup

**Decision.** Reuse the existing shared-throughput Cosmos database. Add a read-only maintenance container partitioned by shop ID, plus a local fixture with the same normalized shape. Walk all continuation pages within a bounded authorized shop partition and filter permitted jobs before deriving distinct assignees. Treat incomplete reads as failure. Derive both UI picker options and group membership from that complete set.

**Why.** A job page cannot supply all filter choices. A job with checklist and parts-order children fits in one document. A bounded shared domain evaluator can handle complex child filters and every sort order consistently without multiplying composite indexes. The work adapter can implement the same query contract more efficiently in its data product. [Cosmos self-joins](https://learn.microsoft.com/en-us/cosmos-db/query/join) · [Continuation pages](https://learn.microsoft.com/en-us/cosmos-db/query/pagination) · [Indexing and sort constraints](https://learn.microsoft.com/en-us/cosmos-db/indexing)

**Alternative.** Push every filter and sort into Cosmos immediately, or load the entire shop roster into the browser. Keep only the authorized work subset in the server-side evaluation, and page the independent assignee options for the client.

## Display-name matching

**Decision.** Resolve a person selector and a name-group selector differently. Prefer an exact full display-name match for a single-person selector. Otherwise look for eligible prefix matches and ask when multiple distinct IDs qualify. Run explicit starts-with and contains predicates case-insensitively, dedupe by ID, and resolve groups server-side over the full eligible set. Use the storage adapter's case-insensitive lookup if a future data path pushes this into the database. [Prefix search](https://learn.microsoft.com/en-us/cosmos-db/query/startswith) · [Substring search](https://learn.microsoft.com/en-us/cosmos-db/query/contains)

**Why.** “Morgan” identifies one person, potentially ambiguously. “Everyone whose name contains Morgan” identifies a group. A picker can show a limited page of candidates while a deliberate group action still resolves every match.

**Alternative.** Let the model select IDs from all names or resolve a group using loaded picker options. Both would tie correctness to prompt size or pagination. Keep the name resolver deterministic.

## Evaluation and telemetry

**Decision.** Store synthetic conversation cases and expected results in the repository. Use MLflow on the evaluation side with ephemeral local tracking and field-based custom scorers. A thin HTTP wrapper calls the app, carries the conversation and view state, and scores observed results. Use an explicit CI artifact for synthetic reports. Runtime adoption events contain approved operation metadata only. [MLflow agents](https://mlflow.org/docs/latest/genai/eval-monitor/running-evaluation/agents/) · [Code-based scorers](https://mlflow.org/docs/latest/genai/eval-monitor/scorers/custom/) · [Application Insights custom events](https://learn.microsoft.com/en-us/azure/azure-monitor/app/opentelemetry-add-modify#send-custom-events)

**Why.** The same cases and scorers can target another assistant API and model provider. Exact results and permissions can be graded without a second model call. The current workspace serializes chat content in tab storage, so Fleet needs a transcript-free persistence path and work integration should check the host's policy before using any transcript persistence or instrumenting live calls.

**Alternatives.** Promptfoo for a lighter prompt comparison, and a managed MLflow registry for centralized tracking. Start with the chosen local MLflow evaluation and keep live provider calls budgeted.
