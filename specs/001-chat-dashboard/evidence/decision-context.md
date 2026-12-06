# Decision context follow-up

This run revisits both previous Decision suites and evaluates a fresh 30-case
set for ordinal pages, directional sorting, and trip references. The new
fixture includes remembered trip IDs, conflicting transcript text, and
references without a successful open in the current chat. Prior fixtures
keep their original expected outcomes.

[Evaluation inventory and commands](../evals.md)

## Live results before arrival filtering

The GitHub workflow evaluated Microsoft Decision 1.1 at revision
`e7dc552c22f36f865a7cd51189ccab5570455318`. The correctness gate requires at
least 90% exact outcomes and all critical cases to pass.

| Suite | Exact outcomes | Critical | Gate | Unintended operations |
| --- | ---: | ---: | --- | ---: |
| Holdout | 29/34 (85.3%) | 13/13 | Fail | 0 |
| Phrasing | 30/32 (93.8%) | 14/14 | Pass | 0 |
| Context | 27/30 (90.0%) | 12/14 | Fail | 0 |

Of the 10 misses, five came from candidate generation, three from local rules,
and two from model selection. Decision selected the expected action sequence
in 54 of the 55 cases where it was offered. In the context suite, one critical
miss lacked the expected reopen action even though the chat held a remembered
trip ID. The other selected unsupported where the expected outcome was to ask
which trip the user meant. The third miss was a local clarification where the
case expected only the weekend filter to be cleared.

These suites used their original expectations, including cases that declined
arrival filtering before it was implemented. The GitHub workflow completed
and uploaded reports. The correctness gates above describe the model results.

[GitHub run and JSON reports](https://github.com/Joaolfelicio/chat-dashboard-poc/actions/runs/47588580114)
