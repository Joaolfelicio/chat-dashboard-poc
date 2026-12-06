# HTTP Contract — Chat dashboard v0.1

The [OpenAPI document](openapi.yaml) describes the wire format. The application uses
relative URLs on one origin. The local stub requires no sign-in. In the hosted pilot,
only the project owner can use the app endpoints interactively. The dedicated smoke
identity can call the read-only dashboard route. Credentials and authorization are enforced server-side.

## Requests

| Operation | Contract |
| --- | --- |
| `QUERY /api/dashboard` | Send the complete filter set, sort and page as JSON. Return summaries and table data for the same scope. The request is read-only, idempotent, and sends `Cache-Control: no-store`. Reject unsupported methods with 405 and `Allow: QUERY`. |
| `POST /api/assistant/interpret` | Send the new message and current conversation context. Return ordered operations, a clarification, or an unsupported outcome. The endpoint never commits dashboard state, counts adoption, or sends success copy. |
| `GET /api/trips/{tripId}` | Return one existing trip's details regardless of active filters. Unknown IDs return 404. |
| `POST /api/analytics/interactions` | Accept only committed, eligible action metadata. A new event and an identical retry both return 204. A conflicting reuse within the same pilot partition returns 409. |
| `GET /healthz` | Return a minimal readiness response once the configured trip source and dataset are ready. The hosted probe may use an authentication exception scoped to this path. |

## Operation semantics

- `set_filters` patches accepted fields. An omitted field preserves the old value,
  and null clears it. `clear_filters` clears all values. Both reset page to one.
- `set_sort` applies duration ascending, descending, or fixture order and resets
  page to one. A following `set_page` applies to the newly sorted or filtered result.
  The adapter resolves relative page requests against the intermediate state.
- `set_trend_mode` changes only the line or bar presentation. `open_trip` selects
  an ID and requests a detail read. Neither changes the matching dataset.
- No partial commit. Validate operation order and the tentative view, satisfy all
  required reads, and check the originating chat revision before applying any change.
  Render confirmations from the result actually committed. A retry keeps its originating
  chat, interaction ID, and source attribution. A failed data read leaves the last valid
  view intact and emits no successful adoption event. The first successful commit of
  an eligible change emits one event, including when an explicit retry commits it.
- Return JSON errors with a stable code and a public message. Use 400 for malformed JSON,
  415 for unsupported content type, 422 for invalid fields or page, 404 for a missing trip,
  and 503 for a temporarily unavailable dependency. Treat a clear zero-match filter as
  success for page one. Never log prompt bodies or filter values as part of an error.

Verify `QUERY` by inspecting the actual request method and expected data in browser and
network tests. The Vite proxy, if used, gets the same method check. At Azure ingress,
capture the negotiated protocol. The owner-only pilot requires a successful
HTTP/2 QUERY. Record HTTP/1.1 behavior as compatibility evidence. A 405 or
ingress rejection is never retried as a different method.
