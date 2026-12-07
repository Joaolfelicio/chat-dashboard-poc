# Evaluate Decision through C#

Run the deterministic provider check with the .NET 10 SDK.

```sh
dotnet run --project backend-dotnet-tests
```

For the live eval, open **Actions → Foundry model evaluation** on `main`.
Select `dotnet-decision` and confirm the reviewed preflight. GitHub gets
a short-lived Foundry token through the existing federated identity and
runs the fixture API on its own loopback interface. Download
`foundry-eval-dotnet-decision` for the JSON results and commit SHA.

The [fixture](../../fixtures/evals/dotnet-decision-v1.json) expects 10
prompts to use Decision and four to resolve locally. It scores exact
actions, ranked IDs, answer text, and response source. The workflow
allows up to 14 Foundry requests, paces calls, and requires all critical
cases and at least 90% overall. The report includes interpretation timing
and any token usage returned by Foundry.

The [endpoint](../../backend-dotnet/Features/Assistant/Interpret/InterpretMessageEndpoint.cs)
builds a typed interpretation. The [Foundry client](../../backend-dotnet/Features/Assistant/Interpret/Decision/DecisionClient.cs)
asks Decision to accept or decline the complete candidate. The candidate
includes the proposed operation and criteria. The app keeps computed answers
and resolved lookup results out of the candidate sent to Foundry. Invalid output
or provider failure returns an error using the existing frontend retry path.

The production C# runtime identity and data providers are later milestones.
