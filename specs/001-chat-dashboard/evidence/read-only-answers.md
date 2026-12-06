# Read-only trip answers

Decision selects a typed read operation. Rust applies the scope, queries
the trip repository, calculates the answer, and returns it to the chat.
Opening a ranked trip is a separate action grounded in the last ranked
reply in that chat. Normal page navigation and dashboard filters use their
existing paths.

## Probe with live Decision

An independent tester knew only the visible chat and dashboard features. The
first six prompts below came from that tester. June was selected for the first
six prompts. For the separate-date example, the dashboard showed Union
departures in April. The final three prompts used Market Mondays on page 3.

| Prompt | Result |
| --- | --- |
| How many rides are in this view? | 388 June trips. |
| For these dates, how many rides ended at Union on weekends? | 21 June weekend arrivals. |
| Did more rides start at Market or Union on Saturdays? By how many? | 9 from Market and 12 from Union. Union had 3 more. |
| What was the longest e-bike ride in this view? | Trip #621, 67 minutes. |
| Open that trip. | Opened #621 from the previous answer. |
| Was Market busier than Union? | Asked which metric to compare. |
| How many trips went from Market to Union in June? | 14 from a separate June query. |
| What are the three longest trips in this view? | #70, #69, and #522, in descending duration order. |
| Open the second one. | Opened #69 from the previous answer. |
| Which station had the most delays? | Declined the unsupported metric. |

All ten outcomes matched expectations. Six used live Decision and four
used local rules for clarification, unsupported metrics, and references to
the preceding ranked answer. Each answer returned only a message and
optional ranked IDs, with no dashboard action. Chromium and iPhone WebKit
also verified the table rows, date and station filters, page, and the
ranked-trip drawer. The browser sent no dashboard query for the ranked
answer or the trip-details follow-up.

## Scope and limits

A question uses the active filters unless it supplies a different value for a
filter or explicitly asks to use the full dataset. A comparison changes its
grouping dimension for the separate query. An explicit current-view request
that would replace an active constraint asks for clarification. The reply
describes the filters it used. Rankings show up to eight trips in duration
order, with trip ID as the stable tie breaker.
