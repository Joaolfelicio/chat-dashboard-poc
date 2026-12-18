# Fleet analytics interpretation contract (proposed)

The existing `POST /api/assistant/interpret` Fleet branch accepts the current dashboard and optional previous analytics context. Extend its strict model response with one analytics target. The dashboard query and its mutation contract remain separate.

Example model plan for “Who has the most overdue jobs across this shop?”

```json
{
  "shopRelation": "active",
  "plan": {
    "target": "analytics",
    "query": {
      "scope": "all",
      "measure": "jobCount",
      "groupBy": "owner",
      "filters": [
        {"operation": "intersect", "field": "deadlineState", "operator": "equals", "value": "overdue"}
      ],
      "orderBy": "countDescending",
      "limit": 1,
      "subjects": null
    }
  }
}
```

The renderer receives computed result fields, for example a synthetic fixture outcome with two tied owners.

```json
{
  "analytics": {
    "scope": "all",
    "measure": "jobCount",
    "total": 5,
    "groups": [
      {"label": "Casey Morgan", "count": 2},
      {"label": "Morgan Taylor", "count": 2}
    ],
    "limit": 1,
    "hasMoreGroups": true
  },
  "message": "Casey Morgan and Morgan Taylor are tied at 2 overdue jobs each in the authorized shop.",
  "query": null
}
```

This illustrative result includes the ties at the limit and is not a recorded fixture score.

## Supported query shapes

- Scope is `current`, `all`, or `previous`. The last two refer to the active authorized shop or validated previous analytics context.
- The measure is `jobCount`. Grouping is optional and limited to primary status, deadline state and owner.
- A group can be ordered by count and may have a positive bound. Include ties at the cutoff. If the result exceeds the supported output bound, ask the user to narrow the question instead of silently dropping groups.
- Temporary filter changes use the shared Fleet field definitions and typed values. Expose explicit intersect, replace, and remove operations. Preserve an existing predicate on intersection, even when the result is empty. If an intersection cannot be represented by the existing field matcher, clarify or validate a combined predicate through the common matcher before execution. The model can request assignee resolution by name and existing assignment type. The executor rejects ambiguous or inaccessible inputs before calculating results.
- Comparison subjects specify two allowed status values or two named job owners within one group domain. Return each count, including zero, and a signed difference or tie.
- The query shape cannot contain dashboard edits, page operations or record mutations. A dashboard edit request uses the existing plan target.
- A successful result includes effective previous-context state for follow-up. The API validates any client-carried context and all resolved identifiers again. Do not send raw internal stable IDs as natural-language prompts. The analytics branch owns its pending name clarification, including the original read-only plan. A selection cannot become a dashboard edit. Clear individual answer references when an aggregate supplies no job references.
- Analytics output is deterministic from the effective query, authorized data and fixture date. No model-generated counts or prose requiring a second call.
- Inference failure or unsupported plans return the normal typed error or clarification. A read-only answer never returns an applied dashboard query or Undo mutation.
