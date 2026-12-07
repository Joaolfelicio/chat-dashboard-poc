# Feature specification — C# Cosmos trips and pilot access

The C# pilot reads the existing versioned Cosmos trip documents with its
managed identity. Local mode uses the checked-in fixture and remains usable
without Azure. The current app and automation keep their existing routes.

- The full dashboard uses matching Cosmos records for its metrics and charts.
  A numbered page request uses a parameterized Cosmos offset and limit and a
  stable trip-ID tiebreaker. Both paths follow Cosmos continuations and keep
  the established empty-page and invalid-page behavior.
- Trip details use a Cosmos point read. Assistant answers and lookups use a
  cached snapshot of the same immutable trip version. A failed or incomplete
  snapshot can be retried and must not supply answers from a different source.
- Readiness confirms the seed can be read in pilot mode. Pilot configuration
  requires Cosmos, managed identity, and the owner authorization policy.
- The Container Apps ingress supplies a validated Entra principal. The owner
  has access to the workspace. The smoke identity only runs dashboard queries.
  The benchmark identity can use its limited routes on its labeled host.
  Neither automation principal can record or report adoption.
- The HTTP contract, Cosmos transport and query behavior, and pilot access
  matrix are checked offline. This change prepares the C# runtime mode. A
  separate release change stages its image behind the real Azure ingress.
