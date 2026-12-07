# C# Decision evaluation evidence

The first GitHub run passed the four local safeguard cases. Foundry rejected
the ten model requests before returning a choice. A diagnostic sent the
same synthetic JSON twice. The known-length body returned HTTP 200.
Chunked HTTP/1.1 framing returned HTTP 400 with
`no_content_length_header`. [Initial CI run](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47862309361)

The corrected client serializes the complete JSON body before sending it.
An offline regression check now requires a positive `Content-Length`.
The live verification from a loopback C# API against the configured Azure
Decision 1.1 deployment produced these results.

| Measurement | Result |
| --- | ---: |
| Exact outcomes with the expected source | 14/14 |
| Critical cases | 12/12 |
| Responses selected by Decision | 10 |
| Outcomes handled locally | 4 |
| Median interpretation time for Decision responses | 126 ms |
| Reported input tokens | 4,933 |
| Reported output tokens | 10 |

The 126 ms result measures the C# interpretation endpoint including the live
model interaction. Browser rendering and dashboard data refresh are separate.
The suite covers this [14-case fixture](../../fixtures/evals/dotnet-decision-v1.json).
It does not replace the existing broader Rust model suites or a hosted C#
browser timing run.
