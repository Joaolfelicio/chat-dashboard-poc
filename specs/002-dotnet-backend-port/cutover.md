# C# pilot cutover

The release defaults to building and staging the .NET image on protected
`main`. The Rust image and contracts remain available for parity checks,
seeding, and fallback releases. The existing deploy and rollback steps still
verify the image digest, the candidate hostname, and the primary revision.

## Release evidence

- The [first C# Azure stage](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47881604126)
  passed HTTP/2 smoke checks and recorded 374 ms warm p95 from Send to commit.
- The [final stage](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47947314198)
  passed the HTTP/2 and access checks, read the last numbered page from Cosmos,
  and passed all 20 warm Chromium samples at 267 ms p95 from Send to commit.
- The [promotion](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47948667642)
  passed the public URL smoke checks. A separate Azure control-plane read
  verified 100% of primary traffic on the tested C# image digest and confirmed
  that the previous Rust revision remained active for rollback.
- The owner Cosmos report returned the same 180 existing adoption events before
  and after promotion. CI tested that the smoke and benchmark identities could
  not record adoption events. The C# write path was verified offline.

AI interpretation changes belong to the next milestone. The cutover keeps
the tested C# interpretation path and the existing React experience.
