# Design decisions

## Model contract

**Decision** — Add a read-only analytics target to the Fleet structured plan. Express scope, aggregate operation, optional grouping, filters, comparison subjects, count order and limit as typed fields.

**Rationale** — The current Fleet schema already distinguishes read-only information, dashboard changes and clarification. A dedicated analytics shape supports new groupings without introducing a separate hardcoded intent for every wording. Only the server computes results.

**Alternatives considered** — Reuse a dedicated operation per question like `partsBlockers`, which grows the schema as question types grow. Free-form query text or generated SQL would require a new validation and authorization surface. Keep the existing Luna deployment instead of adding a router or second call before the baseline is measured.

## Shared matching and aggregate execution

**Decision** — Reuse authorized Fleet jobs and shared field matching, then aggregate distinct job IDs before pagination.

**Rationale** — `MaintenanceQueue.Read` currently supports all matching rows for read-only blocker queries. `MaintenanceFields` already resolves assignee IDs, validates typed values, and applies same-child conditions. A small common matching projection enables the analytics slice to count and group the same service-job set. Use source owner IDs for grouping because display labels can collide. Eligibility comes from the current scoped assignments, not the global people dictionary. Use existing status computation and its fixture clock: completed jobs have no overdue flag, so completed-and-overdue is a zero case. The parts-blocker flag is independent of headline status. The precomputed dashboard status cards have their own facet semantics and are unsuitable for counting an already-filtered group.

**Alternatives considered** — Duplicate predicates or aggregate the visible rows, both of which can disagree with the dashboard. Use a separate data store or aggregation framework, which would increase cost and integration complexity for the current fixture.

## Answer state

**Decision** — Carry effective analytics scope, normalized filters, grouping, ordering and comparison subjects as validated volatile previous-answer context. Keep the applied dashboard query and previous analytics context separate.

**Rationale** — Follow-up requests such as “how many of those are overdue?” inherit the last answer's scope. A current view can change independently. On every subsequent answer resolve current authorization and revalidate previous states. Expose distinct intersect, replace, and remove operations. Preserve same-child matching by routing all criteria through the common matcher. A compound intersection that the matcher cannot represent must clarify or extend the shared predicate compiler with tests. Only verified stable IDs or allowlisted field values survive resolution. Clear context when the shop changes. Ask which scope when a changed view and the last answer conflict. A previous-result edit also rechecks the current authorized matching-set fingerprint and whether the result is representable using supported dashboard filters. A stale match requires a refreshed answer and confirmation.

**Alternatives considered** — Derive state from prompt transcript alone, which has been unreliable for previous follow-ups. Persist prompts or previous answers centrally, which would expand the storage and telemetry surface.

## Evaluation

**Decision** — Extend the existing synthetic scorer with structured exact analytics assertions and add feature-specific cases, reusing its live request caps and offline plan replay.

**Rationale** — Numeric results, group identity, scope and ordering can be scored directly. Live natural-language interpretation and deterministic execution need separate evidence. Keep the existing comparison manifests untouched; use an independent holdout only after the analytics contract is implemented.

**Alternatives considered** — A new evaluation platform or hundreds of generated cases as part of this feature. Those are the scope of the separate evaluation-framework expansion.
