# Research — Chat-attached dashboards v0.1

## HTTP QUERY and compatibility

**Decision** — Use the literal uppercase method with a JSON body. Serve the static build
and API from the same Axum origin. Demonstrate the first local browser check against
Axum directly. Use a Vite proxy for development only after checking it forwards QUERY.
Axum 0.8 lacks a QUERY method filter, so use a path-scoped handler that checks the
method before decoding the body. Use OpenAPI 3.2's native `query` key.

**Rationale** — QUERY is defined as safe and idempotent by RFC 10008. The same origin
avoids a browser preflight for this method. Node 26 LTS is the planned tooling line.
A local request-object check on this workspace's Node 26.13.1 recognized QUERY and
preserved the JSON body. That check did not cover the browser network path.

**Alternatives considered** — GraphQL and POST with JSON were discussed. Neither
addresses the PoC's chosen goal of validating HTTP QUERY. GET with a body is unsuitable
for browser Fetch.

**Evidence and remaining gate** — Envoy added HTTP/1 recognition in 1.40 and
documented that HTTP/2 could already forward the method. Azure does not document the
managed ingress version or commit to forwarding QUERY. Smoke-test negotiated HTTP/1.1
and HTTP/2 through the real Azure hostname and check the browser result. Archive any
failing response and whether it reached Rust. An ingress rejection blocks pilot release.

Sources: [RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html),
[Fetch](https://fetch.spec.whatwg.org/), [OpenAPI 3.2](https://spec.openapis.org/oas/v3.2),
[Axum method routing](https://docs.rs/axum/latest/axum/routing/method_routing/fn.any.html),
[Envoy 1.40](https://www.envoyproxy.io/docs/envoy/v1.40.0/version_history/v1.40/v1.40.0),
[Azure ingress](https://learn.microsoft.com/azure/container-apps/ingress-overview).

## Client state and shared controls

**Decision** — Use assistant-ui ExternalStoreRuntime as a UI adapter. Store session
state and suggestion origin in React. Use fill-draft suggestions and attach origin
metadata at Send. Route both UI and chat through the same action reducer and query code.

**Rationale** — Transcript, drawer, and dashboard must switch together. Revision checks
keep late requests scoped to the correct conversation. Draft-only suggestion metadata
requires explicit ownership in the app.

**Alternatives considered** — A second chat-owned state store and a hosted thread
service would add synchronization or persistence outside the agreed browser session.

Sources: [ExternalStoreRuntime](https://www.assistant-ui.com/docs/runtimes/custom/external-store),
[suggestion metadata](https://www.assistant-ui.com/docs/guides/suggestions#custom-metadata).

## Assistant model and eval

**Decision** — Keep a stub for PR validation. Trial Jev for bounded action choices.
Resolve explicit IDs, dates, and text literals in code and ask for clarification
when they cannot be resolved. Use an available compact Foundry structured-output
model as the comparison and provisional fallback, with GPT-5 mini as the first
candidate to check. Send each provider the same synthetic contexts and grade the
same validated action contract.

**Rationale** — Jev answers focused typed questions. A prompt can also require arbitrary
text, exact date or number values, or ordered operations. The Foundry JSON schema
constrains shape. Shared Rust validation still determines whether a value and
operation are valid. Measure correctness and cost alongside observed latency.

**Alternatives considered** — Two live models in the default path and a separate
eval platform add cost and complexity before we have evidence. A single repository
runner and one production model configuration suffice for the pilot.

**Remaining gate** — Record actual provider access, region, quota, pricing, and
data handling. Run the labeled cases and select the model before pilot deployment.
Unavailable candidates are recorded with the specific reason. Review the proposed
correctness gate before live comparison. The clarified warm p95 target is 2.5 seconds
and the ceiling is 4 seconds. Measure cold starts separately.

Sources: [TypeSafe docs](https://docs.typesafe.ai/introduction),
[TypeSafe Choice](https://docs.typesafe.ai/primitives/choice),
[Foundry structured outputs](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/structured-outputs).

## Delivery, identity, and telemetry

**Decision** — Deploy one Consumption Container App from Bicep via a main-only manual
GitHub Actions workflow. Use immutable image digests, Entra sign-in assigned to the project
owner, with an API check on the expected tenant and immutable owner ID, and a restricted
CI smoke identity. Prefer ACR Basic with managed-identity
image pulls if its recurring charge fits the budget. Use a single LRS storage table
for adoption writes, via an app managed identity scoped to the table, and an owner-only
date-range report using a Table read identity.

**Rationale** — One app preserves same-origin behavior. ACR supports credential-free
runtime pulls with managed identity. A keyed table can deduplicate successful
interactions across restarts. Limit operational logging and keep raw prompts and filter
values out of adoption events.

**Alternatives considered** — Private GHCR avoids an ACR fixed fee but requires a
package-read credential for pulls outside GitHub Actions. Structured stdout plus
log aggregation has lower application complexity but weaker delivery and dedup
guarantees. The static trip fixture needs no database.

**Remaining gate** — Verify region and quota before provisioning. Estimate Azure infrastructure,
storage, logging, and expected model use against the US$10/month budget. Document how
to check actual spend. Bootstrap GitHub OIDC and its initial role grant with the actual repository subject. Scope deployment
and any role-assignment permissions to the roles and pilot resources required. The
GitHub workflow manages app resources after bootstrap. Validate the smoke app role
explicitly, keep it read-only, and verify signed-out visitors and other signed-in
accounts are denied.

Sources: [Azure Bicep deployment](https://learn.microsoft.com/azure/azure-resource-manager/bicep/deploy-github-actions),
[GitHub Azure OIDC](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-azure),
[Container Apps billing](https://learn.microsoft.com/azure/container-apps/billing),
[managed-identity pulls](https://learn.microsoft.com/azure/container-apps/managed-identity-image-pull),
[ACR pricing](https://azure.microsoft.com/en-us/pricing/details/container-registry/),
[Entra app authentication](https://learn.microsoft.com/azure/container-apps/authentication-entra),
[Table Storage identity](https://learn.microsoft.com/azure/storage/tables/authorize-access-azure-active-directory).

## Browser and device coverage

**Decision** — Run Playwright on desktop Chromium and an iPhone-sized WebKit profile
with the stub. Use automated accessibility scans and explicit keyboard and drawer-focus
checks. Run the primary flow on physical iPhone Safari before pilot acceptance.

**Rationale** — Browser automation covers the real method and routes. Playwright's
WebKit build and an emulated viewport cannot verify a real Safari software keyboard.

**Alternatives considered** — HTTP-only integration tests and screenshot review are
useful alongside browser tests. Neither can prove the method travels from browser to
server or that chat and dashboard state remain coordinated.

Source: [Playwright browser coverage](https://playwright.dev/docs/browsers#webkit).
