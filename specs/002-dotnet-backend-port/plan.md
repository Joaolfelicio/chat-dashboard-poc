# Implementation plan — Dashboard backend port

## Summary

Implement the fixture-backed dashboard query and two-turn filter workflow as a
parallel ASP.NET Core Minimal APIs service. Run the HTTP contract and labeled
prompt outcomes against both services. Run the existing React interface against
C# in desktop Chromium and mobile-sized WebKit.

## Technical context

- **Runtime** — C# on .NET 10 LTS, using ASP.NET Core Minimal APIs and built-in JSON serialization.
- **Data** — Read the shared synthetic fixture at startup. Compute filters, aggregations, and pages in memory.
- **Contracts** — Reuse the existing OpenAPI contract and frontend request shapes.
  Record the C# parser as a distinct assistant source.
- **API architecture** — Organize Minimal APIs by use case. Each endpoint slice
  owns its registration, request types and validation, and feature logic.
  Share the fixture and HTTP parsing, and reuse a request contract when a
  second endpoint accepts that same payload.
- **Verification** — Run the parity checks and browser tests in required PR CI.
  The first milestone has no cloud resources or live model calls.

## Constitution check

The owner-approved parallel port preserves chat ownership, query semantics,
the responsive React view, synthetic fixtures, and separate model and deployment
verification. The Rust deployment stays the reference during this milestone.

## Scope and implementation order

1. Keep the shared browser and API contracts as the reference. Establish literal
   HTTP `QUERY`, typed actions, both filter counts, and the no-change case as
   executable expectations. Run them against Rust first.
2. Add fixture loading, dashboard query validation, filtering, summary buckets,
   stable sorting, pagination, and the projected table result.
3. Implement the first slice's local prompt grammar and emit partial filter
   patches. The frontend applies the patch and fetches the dashboard through
   the same path as Rust.
4. Verify API parity and the untouched dashboard flow in both browser sizes.
   Record remaining work and estimate a full parity release.

The full port needs the Decision provider and scorer integration, remaining
assistant actions, read-only answers, trip details, adoption recording, Cosmos
data access, access control, and release image and benchmark validation. Keep
the existing hosted gate and use a staged revision before a later cutover.

## Layout

- `backend-dotnet/` contains the parallel Minimal APIs service.
- `backend-dotnet/Features/Dashboard/Query/` owns the literal `QUERY` endpoint.
- `backend-dotnet/Features/Assistant/Interpret/` owns interpretation.
- `e2e/port/` contains the contract and browser checks.
- `e2e/port.config.ts` runs both services without deployment credentials.
- `backend/` stays the Rust reference.
