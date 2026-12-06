# Named-day follow-ups

The day-of-week chart could group trips by exact day. The dashboard query
previously accepted only weekdays or weekends, so the assistant had no
operation that meant Monday. The fix adds an exact day to the shared dashboard
filters and offers Decision a typed patch using it. The workspace applies it to the existing filters, keeps the original sort,
and queries page one. The same field can be edited or cleared from the dashboard.

## Targeted comparison

The probe exercised the real model adapters through the local interpretation
API with synthetic data. The assistant received the prompt, the active query,
and up to four recent messages. Action cases required exact typed operations,
including omission of fields the user wanted to keep. The first case also
applied the patch and checked that the fixture query returned 21 trips. The
last two cases exercised local safeguards before the model call.

| Prompt | Active view or history | Expected |
| --- | --- | --- |
| And that were on Monday | Market departures, after “Show me all trips from market” | Add Monday. Keep Market. |
| Now only on Tuesdays, please. | Market and Monday, page two | Replace Monday with Tuesday. Reset to page one. |
| And just e-bikes? | Market and Monday | Add e-bike. |
| Same dates, but only Sunday rides. | Market with a June date range | Add Sunday. Keep both dates. |
| Keep those filters and put the longest rides first. | Market and Monday | Set descending duration sort. Keep both filters. |
| Next page for these results, please. | Market and Monday, page one, descending duration | Move to page two. Keep both filters and the sort. |
| Clear the day-of-week filter. | Market and Monday | Clear the exact day. Keep Market. |
| Show the Market trips on the same day of the week I asked for with Union. | Market active. Earlier user message asked for Monday trips from Union. | Add Monday. Keep Market. |
| How many of those were on Monday? | Market active | Decline the unsupported read-only count without changing the dashboard. |
| Only Monday or Friday. | Market active | Ask for one day without changing the dashboard. |

## Results

| Adapter | Exact outcomes | Exact model-routed outcomes |
| --- | ---: | ---: |
| Microsoft-Decision-1.1 | 9/10 | 7/8 |
| GPT-5.4-nano with typed Responses output | 4/10 | 2/8 |

Both adapters passed the two local safeguards. Decision correctly interpreted
all seven model-routed requests based on the active view, including the
reported Monday follow-up. Its request returned in 488 ms, including the
first connection from the probe, and the dashboard query returned 21 rows
across three pages. The six other successful Decision calls took 103–122 ms.
These are local API timings with live Foundry inference.

The earlier-Union reference was the Decision miss. The current request had
no named day and the candidate generator did not offer a Monday action.
Decision asked for clarification, preserving the dashboard. The structured
adapter rejected five responses as invalid. It also proposed clearing all
filters and setting page one when asked to clear only the day-of-week filter.

This is a targeted probe of two existing adapters, with one sample per case
per adapter. Keep Decision for dashboard changes. Future evaluation can
test candidates grounded in previously applied actions, and measure a
more capable model on history references with the same safety checks
before changing the default. [Previous model comparison](model-eval.md)
