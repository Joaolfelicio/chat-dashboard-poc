# C# pilot cutover

The release defaults to building and staging the .NET image on protected
`main`. The Rust image and contracts remain available for parity checks,
seeding, and fallback releases. The existing deploy and rollback steps still
verify the image digest, the candidate hostname, and the primary revision.

The first [C# Azure stage](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47881604126)
passed HTTP/2 smoke checks, verified the last numbered page in Cosmos, and
completed all 20 warm browser samples at 374 ms p95 from Send to commit.
The final candidate must pass the same gates on the merged revision before
promotion through the [release runbook](../../infra/README.md#stage-measure-and-promote).

AI interpretation changes belong to the next milestone. The cutover keeps
the tested C# interpretation path and the existing React experience.
