# Filter wording and typos

The [filter wording suite](../../../fixtures/evals/filter-wording-v1.json)
checks exact filter patches and whether a request should leave the dashboard alone.
The earlier suites were weighted toward broader flows. Across their five fixtures,
only one expected patch set a named day, two set an arrival station, and three
set a minimum duration. Those counts include cases that update several filters.
An independent reviewer who had no access to the implementation supplied
first-time-user phrasing. The suite includes examples such as “Show me rides that
ended at Central,” “Just show me weekend rides,” and “Only rides that lasted at
least 20 minutes.”

| Coverage | Cases |
| --- | ---: |
| Date, text, departure, arrival, day of week, weekday/weekend, and minimum duration | 6 each |
| Bike type | 12 |
| Typos and literal search | 8 |
| **Total** | **62, including 35 critical** |

## E-bike aliases

Five prompts were sent through the local app with Azure Decision 1.1, an active
Union departure filter, and a June date range. Before the fix, the two full
requests selected the expected actions and three short aliases returned
clarification. After giving Decision a named bike-filter choice and expanding
the recognized aliases, all five selected the expected actions.

| Prompt | Result after the fix |
| --- | --- |
| `electric bike` | Set `bikeType: e-bike` |
| `Only electric bikes please.` | Set `bikeType: e-bike` |
| `Show electric bike trips from Market.` | Set `station: market` and `bikeType: e-bike` |
| `ebikes only` | Set `bikeType: e-bike` |
| `e bike` | Set `bikeType: e-bike` |

The Playwright check verifies that the dashboard's next HTTP `QUERY` keeps Union
and June alongside the new E-bike filter. It then sends “Show rides from Makret on
Monday” and verifies that the app asks for a station, keeps the displayed total,
and makes zero dashboard queries.

## Typo handling

The assistant asks for clarification on selected misspellings in recognizable
filter phrases. Examples include `Makret`, `Modnay`, `Juen`, and a minimum duration
of `2O minutes`. If the value is unresolved, the assistant holds the entire
change, including any other valid filters in the same request. Text search
preserves literal input such as `Unoin`. Coverage is limited to recognized
filter phrases and specific typo patterns.

## Results

| Run | Exact outcomes | Critical cases | Expected clarifications | Unintended operations |
| --- | ---: | ---: | ---: | ---: |
| Rust stub | 62/62 | 35/35 | 13/13 | 0 |
| Azure Decision 1.1 | 62/62 | 35/35 | 13/13 | 0 |

The live run used app code at `0c8a3f3`. Decision classified 49 scored prompts.
Rust resolved the other 13 before calling the model, including all seven typo
clarifications. The literal typo search went through Decision with its text
preserved. Median interpretation took 112 ms and p95 was 241 ms over the scored
cases. Reported token usage, including three setup requests, cost an estimated
US$0.00075 at the configured rates. The dashboard Playwright suite passed 18
tests across Chromium and WebKit.
