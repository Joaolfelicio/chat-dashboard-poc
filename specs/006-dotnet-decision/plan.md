# Implementation plan — C# Decision integration

Use a typed interpretation across the C# assistant. The local candidate builder
owns values and computes answers. A Foundry client submits a single bounded
choice for the complete candidate, and a validated selection returns the
existing interpretation contract. Local ambiguity checks, unsupported requests,
and direct references can complete without calling Foundry.

Use the existing Foundry evaluation identity and reviewed budget for synthetic data.
The runner starts the C# API with a scoped token, input fixture, fixed cap, and
paced requests. Required PR CI exercises the request and response boundary
through a simulated transport and continues to use the deterministic mode for
the browser tests.

This retains explicit authorization and staged rollout from the constitution.
The C# fixture API has no Azure resource provisioning. Results from this slice
do not stand in for the hosted C# deployment or full Rust model-suite parity.
