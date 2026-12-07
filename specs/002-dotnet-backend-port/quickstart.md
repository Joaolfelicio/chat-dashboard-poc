# Run the first C# slice

Use the .NET 10 SDK and the repository's frontend dependencies. From the
repository root, build the UI and start the Minimal APIs app on loopback.

```sh
npm --prefix frontend run build
dotnet run --project backend-dotnet --no-launch-profile -- --urls http://127.0.0.1:18102
```

Open the [local workspace](http://127.0.0.1:18102/), attach **Bike-share trips**,
then send “Show June trips from Union” and “electric bike.” The totals should
be 996, 60, and 24. Open **Response details** to see **C# parser**. Removing and
reapplying E-bike from the dashboard controls should take the view to 60 and
back to 24.

[Program.cs](../../backend-dotnet/Program.cs) serves the React build and
registers each Minimal APIs slice.

| Slice | What to read |
| --- | --- |
| [Dashboard query](../../backend-dotnet/Features/Dashboard/Query/) | The endpoint handles the literal `QUERY` method and projection. Its request validates filters and its view code computes summaries and rows. |
| [Assistant interpretation](../../backend-dotnet/Features/Assistant/Interpret/) | The endpoint validates the prompt and view context. Its interpreter proposes the filter patch that React applies before fetching the updated dashboard. |

Both slices use the [fixture data](../../backend-dotnet/Data/BikeShareFixture.cs)
and [JSON binding](../../backend-dotnet/Http/JsonRequest.cs).

With Chromium and WebKit installed for Playwright, run the shared contract
and both browser configurations.

```sh
npm --prefix e2e exec -- playwright test --config e2e/port.config.ts
```

Close local servers on ports 18101 and 18102 before running the suite. It starts
its own Rust and C# processes. `PORT_REFERENCE_ONLY=1` runs the Rust contract
alone. The same comparison runs in required PR CI. The prototype interprets this
slice locally and uses synthetic fixture data.

## Estimate for the remaining port

| Work | Focused engineering days |
| --- | ---: |
| Port the remaining assistant actions and safeguards, connect Decision, and run the existing eval suites | 2–3 |
| Port Cosmos queries, trip details, and adoption recording with integration checks | 1.5–2.5 |
| Port Entra authorization, package the service, and verify the hosted benchmark and rollout | 1.5–2.5 |
| Total | 5–8 |

This estimate assumes the existing React and wire contracts, Decision deployment,
Cosmos containers, Azure environments, and staged release process stay in use.
It includes test-first development and verification. Model selection drift and
differences in Cosmos pagination and Azure identity behavior are the largest
sources of uncertainty. The release image for this milestone still uses Rust.
