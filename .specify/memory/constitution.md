# Chat Dashboard PoC Constitution

## Core Principles

### I. Chat-first exploration

The app MUST make dashboard actions discoverable in chat through editable starter and
follow-up prompts. The same supported data actions MUST be available through direct controls.
Both paths MUST use the same active filters and produce equivalent results for equivalent inputs.

### II. Conversation-owned dashboards

A new conversation MUST support chat on its own and let the user attach a dashboard by choice.
The transcript and the attached dashboard state MUST belong to that conversation. Switching
conversations, switching layouts, or completing a request from another conversation MUST
preserve that boundary.

### III. Validate dashboard actions

The application MUST validate assistant-proposed actions against the current dashboard's supported
operations and data fields. A reply MUST report a change only after it succeeds. Ambiguous
requests MUST leave the applied view intact while the assistant asks for clarification. Dashboard
data requests MUST be read-only.

### IV. Responsive by design

Every primary flow MUST be usable in iPhone Safari and in representative laptop and desktop
browser windows. A narrow layout MUST make it possible to move between chat, dashboard, and
record details while preserving state. A wide layout MUST keep split view and full-width views
available. Review both the rendered layout and the interactions before calling the flow complete.

### V. Verify the pilot with evidence

Each milestone MUST have a repeatable demo and observable success criteria. The first milestone
MUST work locally using synthetic data and a deterministic assistant stub. Keep representative
prompts and expected outcomes for future model evals. The real model and the cloud deployment
each require their own verification after the local milestone.

## Delivery Constraints

- React with assistant-ui provides the browser experience. ASP.NET Core Minimal APIs
  provide the live pilot API. Rust remains available for parity and rollback.
  Use HTTP `QUERY` for dashboard data and validate its browser-to-server path locally
  and through Azure ingress before pilot releases.
- Keep model calls behind the backend API so the local stub and the eventual model can serve
  the same dashboard actions. Pick the pilot model in the plan.
- Use the owner's public GitHub repository for project source and Azure for the pilot.
  PoC data and evaluation fixtures MUST be synthetic. Proprietary work data, internal
  identifiers, and credentials MUST stay out of the repository and public artifacts. Target
  free allowances where practical and review expected costs before provisioning paid resources.
- v0.1 supports browsing a preset dashboard. Resizing, replacing, and changing the metrics
  of individual widgets belong in a separate spec.

## Review Sequence

1. Review and ratify this constitution with the project owner.
2. Review the feature specification against the constitution and agree on acceptance criteria.
3. Review the technical plan and task list.
4. Set an implementation goal with a browser demo as the finish line.
5. Review the demo evidence and device coverage before calling the milestone complete.

## Governance

The project owner approves the initial constitution and amendments. Document the reason
and impact of an amendment, then review any affected specs, plans, tasks, and acceptance
criteria. Commit and push each completed Spec Kit step to the project repository so the
project history records what changed and when. Commit and push review updates as separate
changes so the original draft stays visible in history.

Use a major version for incompatible governance changes, a minor version for new or
expanded principles, and a patch version for clarifications. Record the review date and the
new version with each approved change.

The December 6, 2026 amendment permits the owner-approved ASP.NET Core Minimal APIs
port alongside the Rust pilot. The affected port spec must require public-contract parity,
eval and timing evidence, and a verified release before cutover.

The December 13, 2026 amendment records the owner's approval of the public repository
with synthetic data only. The change removes the former private-repository constraint.
The Azure pilot remains owner-only.

**Version**: 2.0.0 | **Ratified**: 2026-12-04 | **Last Amended**: 2026-12-13
