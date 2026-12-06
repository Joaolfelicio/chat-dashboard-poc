# First-time-user follow-ups

An independent agent saw a short inventory of the dashboard and chat. It had
no implementation, existing prompts, fixture counts, or prior evaluation
results. It wrote these six sequences and their expected behavior. The prompts
were run verbatim in Chromium against the local app and live
Microsoft-Decision-1.1, with an empty chat and freshly attached dashboard
for each sequence. Each turn inherited the results of the preceding turn.

## Initial run

| Sequence | Prompt | What happened |
| --- | --- | --- |
| 1 | Market on weekends. | Filtered to Market departures on weekends, 59 trips. |
| 1 | Actually Union. | Replaced Market with Union and retained weekends, 56 trips. |
| 1 | And Fridays too. | Incorrectly intersected Friday and weekends, returning zero. The user wanted to add Friday. |
| 2 | Can you show me just e-bikes? | Applied the e-bike filter, 400 trips. |
| 2 | Only rides under 20 min. | Clarified. Only a minimum duration is currently supported. |
| 2 | Any bike is fine now. | Clarified and kept e-bikes. Clearing the bike filter exists, but this wording did not produce the action. |
| 3 | Market or Union, whichever. | Clarified and kept the view. The station filter accepts one station or the downtown group. |
| 3 | I meant ones that started there. | Clarified. The preceding selection was never applied. |
| 3 | How many ended at Union? | Declined the read-only count and kept the view. |
| 4 | Show the last two weeks. | Clarified and kept the view. This relative date range is unsupported. |
| 4 | Actually, just the week before that. | Clarified. The previous range was unavailable. |
| 4 | Where was busiest? | Clarified and kept the view. No station ranking answer was available. |
| 5 | Just Saturdays. | Applied Saturday, 168 trips. |
| 5 | What about Sundays? | Switched to Sunday, 172 trips. |
| 5 | Both, side by side if you can. | Clarified and kept Sundays. Comparing two days side by side is unsupported. |
| 6 | Show Union trips. | Filtered to Union departures, 156 trips on page one. |
| 6 | Next page. | Advanced to page two and kept the Union filter. |
| 6 | Clear the station. | Cleared Union and returned to page one with 996 trips. |

Eight turns produced the expected dashboard changes. Nine produced feedback
and left the view as it was. One applied the wrong change. The unsupported
requests and dependent follow-ups make this exploratory evidence, rather than
a pass-rate estimate for supported controls.

## Changes after the run

When a user asks to add a named day alongside an active day filter, the app
explains how to switch days and preserves the current view. The Chromium
rerun confirmed that “And Fridays too” kept all 56 Union weekend trips and
showed **Rust rule** in the reply details.

The reply's **Response details** panel displays the interpretation source
reported by the API. **Rust rule** covers local decisions that avoid a model
call. **Rust parser** identifies the local stub. **Microsoft Decision**
indicates that the Rust planner offered choices and Decision selected an
outcome. **Structured model** identifies the alternate typed-output adapter.
The source travels with the reply in the browser session. The panel shows
only the path, without duplicating the prompt, payload, or provider output.

The rerun showed **Microsoft Decision** on 16 replies and **Rust rule** on
two. Each displayed label matched the response header. The eight expected
dashboard changes still worked and the remaining ten turns preserved the
view while giving feedback.

## Longest-trip follow-up

A separate probe began with 21 Monday trips from Market and the table on
page three. The owner supplied “Open the trip with longest duration”. The
same independent tester supplied two ways to open the trip and one question
that asked for an answer in chat. Live Decision recognized all three open
requests. Rust ranked the active results by duration and returned the
concrete trip ID.

| Prompt | Result |
| --- | --- |
| Open the trip with longest duration | Open trip #70, 53 minutes. |
| Open the longest ride. | Open trip #70, 53 minutes. |
| Can I see the trip that took the most time? | Open trip #70, 53 minutes. |
| How long was the longest ride? | Asked for clarification and did not open a trip. Answering the question in chat remains a gap. |

Chromium and iPhone WebKit verified that the existing details drawer opened
and the original filters, sort, and page remained in place. With an empty
view, the API explains that no trips match. The contract test also verifies
that ranking uses any filters changed earlier in the same request and
selects the lowest trip ID when durations tie.

## Trip lookup by attributes

The owner clarified that longest duration was one example of identifying a
trip. The same lookup now uses explicit departure, arrival, and exact
duration criteria. An explicit criterion applies only to the lookup. Other
filters are inherited from the active view. Rust searches the full result
set and returns the existing open-trip action only for a unique match.
A tie for longest now asks which trip to open.

Five messages came from the independent tester and were run verbatim. The
three additional cases verified a unique exact match, a tie, and the
reversed route.

| Prompt | Observed result |
| --- | --- |
| Can you open the Market to Union ride that took 18 minutes? | No exact match. |
| Pull up the longest ride that ended at Union. | Opened #984, a 70-minute ride. |
| I’m looking for that short ride from Union to Market, around five minutes. | Asked for an exact duration. Approximate duration lookup is unsupported. |
| Open that Market trip. | Asked for the departure, arrival, duration, or trip number. |
| Show me the Market to Union rides under 20 minutes. | Preserved the view and explained the duration filter supports a minimum. A maximum-duration dashboard filter is still a gap. |
| Open the trip from Market to Union that took 19 minutes. | Opened #729. |
| Open the trip from Market to Union that took 7 minutes. | Asked which trip to open and included #101 and #239 as examples. |
| Open the trip from Union to Market that took 18 minutes. | Opened #238. |

The browser regression opens #729 from a dashboard showing Union departures
on page two. Closing the drawer shows the same 156 Union departures on
page two. The ambiguous seven-minute lookup leaves the drawer closed.
