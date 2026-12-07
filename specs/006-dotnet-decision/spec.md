# Feature specification — C# Decision integration

**Feature**: `006-dotnet-decision`  
**Created**: December 7, 2026  
**Parent milestone**: [Dashboard backend port](../002-dotnet-backend-port/spec.md)

## User scenarios and testing

### User story 1 — Use Decision with the C# assistant

Supported dashboard actions, reads, and trip lookups can use the live model.
The app constructs a validated candidate and Decision can select the operation
or abstain. The app executes only a selected candidate. Clarifications and
unresolved requests can be handled directly without incurring a model call.

### User story 2 — Know how the request was handled

Response details identify a live Decision selection or the local C# path.
Malformed or unavailable model responses leave the last committed dashboard
in place and produce the existing retryable error where applicable.

## Requirements

- **FR-001** — Use a bounded classification for each complete proposal. The model
  can accept or decline it. The app owns filters, trip IDs, and computed results.
- **FR-002** — Reject unknown, missing, wrong-type, or extra answers at the
  provider boundary. Never apply part of a compound proposal on abstention.
- **FR-003** — Authenticate the evaluation using a scoped, short-lived Entra
  credential from GitHub federation. Bound requests, avoid logging credentials,
  and keep the deterministic suite usable without Azure.
- **FR-004** — Score representative labeled workflow prompts through the C#
  HTTP endpoint and preserve the report and its revision. Check whether model
  calls and local handling match the intended routing.

## Success criteria

- Offline tests cover acceptance, abstention, invalid output, and unavailable
  provider responses, with the existing C# browser suite green.
- The live fixture suite exercises compound filters and paging, trip details,
  read-only answers, ranked references, and local safeguards. It must pass all
  critical cases and at least 90% of all cases.
- The pilot continues to use the separately released Rust image until the C#
  deployment milestone.

## Assumptions

This milestone verifies the C# provider through the fixture-backed API. The
owner approved internal contract changes. The existing React contract is
sufficient for this slice. Hosted C# authentication, Cosmos persistence, and
production routing are subsequent milestones.
