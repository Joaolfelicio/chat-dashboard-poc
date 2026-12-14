# Fleet maintenance verification

The fictional Fleet template uses the same workspace as Bike-share. The fixture has 112 jobs across two shops. The owner scenario can see 111 North shop jobs. Selecting Morgan Lee finds 100 matching jobs even though Lee has no assignment on the first unfiltered page.

| Check | Local result |
| --- | --- |
| C# domain and HTTP checks | Filters and both sort directions, scoped assignee matching, same-child predicates, SSE framing, and exact fixture queries passed. |
| Browser and HTTP regression | Desktop Chrome and iPhone 15 WebKit emulation passed. The mobile and desktop layout checks run in their respective browser projects. |
| Offline MLflow | 14 synthetic conversations, 59 turns with critical repeats. 59 passed and no wrong actions. Recorded model plans exercised C# validation and execution. |
| Cosmos and release | Fake Cosmos transport verified continuation, repeated and missing pages, cross-shop results, and managed identity headers. The pinned Bicep compiler and offline release checks passed. |
| Adoption | UI and chat record the applied operation, field, operator or direction, and source. Tests reject raw filter values and verify that a detail retry does not duplicate the committed queue event. |

Pending release measurements include live model accuracy, source timings, token cost, and the authorized owner's deployed walkthrough. iPhone testing here uses browser emulation. The deployment smoke step uses HTTP/2 to check the Fleet result in Azure after main deploys. [Live eval workflow](../../.github/workflows/fleet-model-eval.yml) · [Verification walkthrough](quickstart.md)


The first live holdout reached Luna and completed several requests before an HTTP 503 stopped the original runner. That run emitted no scores. The runner now keeps completed results, records unavailable turns by error code, and bounds transient retries within the configured request cap. [First live workflow run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/49209380048)
