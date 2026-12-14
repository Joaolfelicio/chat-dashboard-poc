# Fleet dashboard contracts

The existing Bike-share dashboard keeps its current wire shape. The Fleet adapter participates in the same workspace and assistant transport with `templateId: "fleet-maintenance"`.

## Dashboard read

Use the existing `QUERY /api/dashboard` with a Fleet body. Validate the template, authenticated scope, shop, filters, sort columns, page, and optional projection before reading data.

```json
{
  "templateId": "fleet-maintenance",
  "shopId": "shop-north",
  "filters": {
    "deadlineState": { "operator": "equals", "value": "overdue" },
    "assignee": { "scope": "any", "personIds": ["person-017", "person-028"] }
  },
  "sort": { "field": "dueDate", "direction": "ascending" },
  "page": 1
}
```

Return the active view, headline counts, My priorities, and a paginated work queue with the full matched count. Job rows include safe display labels and job identifiers. Use the explicit overdue deadline filter for all overdue jobs. A card click uses headline status and keeps the cards as disjoint buckets. Job assignment filtering uses any of the selected IDs. Multiple child criteria on one type must match the same child. Unknown fields, unsupported operations, and incomplete read results must fail without an applied change.

The field registry supplies the filter type and supported sort directions for every displayed column. Sort display labels using the same comparison in both data modes. For a job column aggregating several matching children, use the first matching known child value in that sort direction, followed by stable job ID. Missing values sort last. Sort child lists by child fields independently. The data row may show assignee names resolved for that row without requiring a membership roster. A committed filter or sort change resets the affected queue to page one. An empty result keeps the requested filters and returns an empty first page. Failed or cancelled changes preserve the applied view. Superseded responses cannot replace the current view.

## Assignee options

`QUERY /api/dashboard/assignees` accepts a JSON body with `templateId`, `shopId`, assignment scope `any`, `job`, `checklist`, or `partsOrder`, and optional search text, match mode, and option continuation. Passing search text in the body keeps display names out of a telemetry URL. Disable body capture and collection of search text.

Build candidates from the full set of authorized jobs and assigned children in that shop. Deduplicate by person ID. A browse request with no search text provides all options through its own pages, independent of the work queue page. A search provides matching options from the same authorized set. Return `personId`, `displayName`, and an approved distinguishing label, with continuation or a complete result indicator. Permission and shop scopes are server-derived on each request. Status, page, sort, and unrelated job filters do not narrow the options list.

The UI picker can select one result by ID or explicitly apply the full name group. A dashboard read for a new group supplies `filters.assignee` as `{ "scope": "any", "nameGroup": { "mode": "contains", "text": "Morgan" } }`. Provide either `nameGroup` or `personIds` for a filter. The assistant can propose the same scoped group selector. The app resolves every distinct eligible ID, applies those IDs before pagination, and returns the committed filter as canonical IDs and a count. The browser does not need the raw search text to replay the applied filter. Validate stored IDs against current access on every read. Reject a direct ID selection outside that scope without revealing the identity, and discard any restored results when access changes. When a group has no matches or lookup is incomplete, preserve the view and return a no-match or unavailable outcome.

Ideal work data product contract: return distinct stable assignee IDs and display names for items visible to the caller in the selected scope. It may expose this as a separate lookup or a browseable filtered projection. A list of people from only the current work page is insufficient. Cache options only within the authorized shop/profile, and clear them on shop or access scope changes.

## Assistant interpretation

Keep `POST /api/assistant/interpret` and existing JSON/SSE framing. Fleet requests carry the Fleet template ID, active shop and view state, and recent turn context needed for interpretation. Accepted typed proposals cover filters, sorting, paging, opening details, read-only answers about the visible work, and clarification.

| User request | Typed selector | Result |
| --- | --- | --- |
| “Assigned to Morgan” | Single person with name fragment | Use exact full-display-name candidates if any exist. Otherwise match prefixes of the full display name or a name word, including surnames. Trim input and compare case-insensitively. Apply a single match, ask if several remain, or explain that none match. |
| “All assignees whose name starts with Morgan” | Name group with `startsWith` | Apply every matching permitted ID. |
| “Everyone whose name contains Morgan” | Name group with `contains` | Apply every matching permitted ID. |
| “Morgan Lee from Repairs” after clarification | Candidate reference | Validate the selected candidate against the active shop, conversation, and current access. |

A value that contains words like “sort” remains a name argument. A named single-person filter without one resolved person cannot be applied. Resolve the name and execute the query without a second model call. Never report a filter change until the resulting work query succeeds. A clarification response leaves filters and sort as they were. Scope changes and stale revisions invalidate candidate and data responses.

For a combined filter, sort, and open request, resolve and validate all queue changes, then query and commit them as one view change. If a queue filter needs clarification or the query fails, retain the prior view. After the queue commits, resolve “the first job” from that result and fetch its authorized detail. A detail failure keeps the new queue and reports the failed open. Retrying the detail does not repeat the filter or sort. Record adoption metadata once for the committed queue change. Guard both steps against stale revisions and scope changes.

## Job details

`GET /api/maintenance/shops/{shopId}/jobs/{jobId}` returns the authorized service job with checklist steps, parts orders, blockers, due dates, and approved display labels. Verify access before returning any identifying data. Use the same not-found response for missing and inaccessible job IDs. Keep the Bike trip-details route available.

## Adoption

After a filter or sort applies, record the dashboard ID, origin, operation, approved field identifiers, operator or direction, and existing interaction identity for deduplication. Do not emit a successful-change event for a rejected, cancelled, ambiguous, or no-op operation. Leave prompt and reply text, raw ID or name values, candidate lists, and HTTP bodies out of telemetry and production traces. The same field IDs support work-side Application Insights custom events.
