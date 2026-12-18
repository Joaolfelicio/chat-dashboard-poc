# Fleet analytics state

| Entity | Fields | Rules |
| --- | --- | --- |
| Analytics plan | Scope, measure, groupBy, includeUnassigned, filter changes, count order, limit, optional subjects | Strict typed shape; supported combinations only. One total plus one compatible group/rank or comparison. includeUnassigned is explicit for owner groups and null otherwise. Job count is the initial measure. |
| Effective analytics query | Authorized shop ID, normalized Fleet filters, grouping, includeUnassigned, ordering/limit, resolved comparison subjects | Use existing Fleet validation. Stable owner IDs are authorized and resolved before execution. Distinguish previous answer from current dashboard. |
| Analytics result | Counting unit, effective scope, total, includeUnassigned, optional group counts, comparison delta, optional row references | Exactly one count per matching job; no unauthorized data; scope disclosed; deterministic tie order. Group total uses the included population. |
| Group | Stable internal grouping key, authorized display label, count | Status/deadline groups use known enum values; owner groups use person IDs or unassigned sentinel. Counts cannot be negative. |
| Previous analytics context | Effective query, shop binding, dashboard revision associated with answer, matching-set fingerprint | Volatile, per chat. Normalize and reauthorize before reuse. Never infer permission from client-sent IDs. |
| Pending analytics clarification | Ambiguous authorized person candidates or scope question, pending analytics query | Keep the originating intent and scope separate from dashboard candidate questions. Validate stale resolutions before executing. |

## State transitions

- New analytics request defaults to current-view filters. An explicit whole-shop request starts from empty filters inside the same access boundary.
- A previous-answer request starts with the previously validated analytics query. Additions intersect existing filters, including conflicting values on the same field. If the matcher cannot represent the conjunction directly, use a validated shared representation or clarify before execution. Explicit replacements or removals change only the specified field. The dashboard is unaffected.
- A successful answer replaces previous analytics context. A clarification or failure preserves the previous successful context and leaves the dashboard untouched.
- A dashboard edit updates the dashboard revision without rewriting the analytics scope. If a later prompt could refer to either scope, clarify. A shop change or removed dashboard clears analytics context.
- Applying a previous analytics result requires a representable and unambiguous queue filter. Recompute the authorized matching set and compare its scope and fingerprint with the prior answer; refresh and request confirmation on change. Do not persist the fingerprint or analytics context.
- Detail opening is read-only. Undo remains tied to the existing dashboard edit state.
- All queries resolve against the current authorized snapshot. Historical snapshot analysis is outside this feature.
