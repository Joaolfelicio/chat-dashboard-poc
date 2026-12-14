# Fleet maintenance data model

## Persistent records

All PoC records and names are fictional. A read-only fixture contains the same domain records as the pilot seed. The seed job records verification evidence by counts and fixture hash.

| Entity | Fields and relationships |
| --- | --- |
| Shop | Stable ID, display name, and time zone. The ID is the partition key for maintenance jobs and the authorized boundary for a dashboard view. A viewer profile has a server-defined set of visible shops and, where configured, visible jobs within them. |
| Person | Stable person ID, display name, optional approved team label. A name can be shared by multiple IDs. Jobs and children refer to the same ID. Display values come from the authorized assignment projection. |
| Service job | Shop ID, job ID, bike ID, title, owner, optional due date, and completion state. Contains its checklist steps and parts orders. |
| Checklist step | ID scoped to the job, title, assignee, optional due date, work state, required flag, and prerequisite IDs within the job. |
| Parts order | ID scoped to the job, title, assignee or supplier, optional due date, order state, required flag, and recorded priority `high`, `normal`, or `low`. |

Use one service-job document with embedded children in the maintenance container. Seed fields for assignment labels from a canonical fictional people fixture during import and keep one approved label per distinct person ID when building the assignee projection. Deny the pilot data identity permission to write job records. Derive caller scope from the authenticated principal and server-side profile, then enforce it before including job or child assignments in a query or picker result.

## Derived values

- Resolve dependency references within a job. The fixture must reject missing references, cycles, duplicate IDs in the same scope, and inconsistent person projections. Completed prerequisites make their dependent actions ready. When multiple steps can run in parallel, an outstanding order does not stop work until it prevents further required progress.
- Derive headline status once per job per snapshot from the [spec rules](spec.md#draft-status-and-priority-rules). Compare date-only deadlines with today in the shop's time zone using a fixed reference clock in tests. A deadline becomes overdue at shop-local midnight following its due date. Emit a separate overdue flag for active work. A blocked overdue job has one headline status and is discoverable through the deadline filter.
- For My priorities, derive an actionable assignment for the viewer from open work they can take to prevent or resolve a delay. Use its own deadline or the earlier parent deadline it can block, then recorded priority for equal dates, then a stable ID. Ship one job row led by its highest-ranked actionable assignment. The slideout can show the other actions.
- Build assignee options from visible assignments across the full active shop, regardless of currently loaded rows or active dashboard filters. Include job ownership, child assignments, or just the selected assignment type. Exclude unassigned work from name suggestions and retain it for a separate unassigned filter. Return distinct person IDs with approved labels. Shared names remain separate options.
- Derive counts from accessible matching jobs with the status-card rules in the specification. Apply sort and paging after filtering. Break ties by a stable job ID and place missing sort values after known ones.

## View and candidate state

Each chat has one attached template. Fleet state carries the shop ID, structured filters, sort, page, headlined job rows, and selected detail. Use the existing browser revision guard so a completed response applies only to the chat, template, shop, and revision that started it. Persist view preferences such as template, shop, layout, sort, page, and approved non-text filters only. Resolve restored values against current permissions before displaying data. Keep display results, raw filter text, name search, Fleet messages, drafts, and retry text in memory. Remove previously persisted message text for that chat when attaching Fleet.

For a name ambiguity, retain the permitted candidate references for that chat and shop in memory. They become stale upon changing the shop, attached template, or applicable view revision. Resolve a later selection against the current permissions. The active filter stores resolved IDs, so a group never relies on which picker options happen to be on screen. Revalidate them on subsequent queries and after profile changes. Display fields may include names during the session. Adoption events contain only operation metadata.
