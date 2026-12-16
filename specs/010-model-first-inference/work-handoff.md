# Dashboard chat integration handoff

Use this brief to start the work integration. The personal PoC tested attaching a dashboard to an existing chat session and interpreting follow-up requests against that dashboard. It used 996 synthetic bike-share trips. The reusable parts are the chat-to-dashboard action contract, the way the API applies it, and the evaluation method.

## What to build first

Use the existing assistant shell and the first dashboard from the approved Figma designs. Attach the dashboard to a chat and provide two views.

- **All work I can access** shows items within the viewer's authorized scope.
- **My Priorities** shows open actions assigned to the viewer where their action can prevent a delay or unblock progress.

Have the work agents inspect the assistant UI, assistant API, and approved Databricks data-serving interface before deciding how to package the code.

- **UI.** Find how the assistant hosts session-specific surfaces. If it has an extension point for a side panel or canvas, use it for the first slice. Use a dashboard microfrontend if the team needs an independently owned or deployed UI and the host already supports that boundary.
- **API.** Look for an existing tool or orchestration boundary in the assistant API. Put plan validation and execution behind that boundary if it can enforce the right access rules and call the data interface. Decide on a separate service after checking ownership, authorization, deployment, and latency.
- **Data.** Identify the approved endpoint and available operations for the chosen Databricks data product. Verify that filtering, counts, and paging can be performed within the user's access scope. Measure the actual query path with representative data and warm and cold requests.

### First demo

1. Start in **All work I can access** with an existing filter, sort, and page. Ask “Which items in this view are blocked by an open request?” The assistant answers over all matching pages, counts each item once, and provides references the user can open. The view stays as it was.
2. Open an item from the answer and read its **Summary**. Show the rule and visible facts that explain the priority or blocker. For example, “Due Friday. One open request is blocking the next step.” Include the request and its assignee only when the viewer is authorized to see them.
3. Say “Show only those.” Resolve this against the last answer and revalidate the view, matching items, and permissions. If anything changed, refresh the answer and ask before applying it. Otherwise apply the result as a single dashboard edit and show its effect.
4. Select **Undo**. Restore the filters, sort, and page from before the edit, using current data and permissions. If the prior page is out of range, show a valid page. Reading a Summary leaves the undo history intact.

### Implementation boundaries and acceptance checks

Use the same data rules for the list, the blocker query, and the Summary. The Summary is rendered from structured facts using a deterministic rule and template. The same inputs and effective date produce the same text. An item can have a Blocked status and an Overdue badge. Keep dependency visibility separate from the visibility of the parent item.

The first slice needs authorized work-item reads, dependency state and visibility, stable item IDs for answer references, and query operations across the authorized result set. Carry the answer's view and result references as short-lived session state so the API can revalidate them. Use the existing assistant API and data-serving boundary if they can enforce those permissions and run the queries. Keep prompts, replies, and raw filter values out of telemetry.

| Acceptance check | Expected result |
| --- | --- |
| An open blocking request matches two items on different pages. One item also has a second blocker. | The answer finds both items, counts each once, and leaves filters, sort, and page as they were. An open request that allows progress does not qualify. |
| A visible item's request is blocking and its due date has passed. | The deterministic Summary explains the visible dependency. Blocked and Overdue both appear. Repeating the request against the same facts and effective date produces the same Summary. |
| Some dependency details are restricted. The view, matching set, or access changes after the answer. | Restricted details are withheld. The assistant refreshes the authorized result and waits for confirmation before applying a different set. |
| “Show only those” changes the filter and resets paging. The user opens a Summary and then selects Undo. | The edit is shown once. Opening the Summary leaves it available for Undo. Undo restores the previous filters, sort, and page where valid and respects current permissions. |

The Fleet PoC provides deterministic blocker facts, scoped queries, answer references, and a detail panel. The work slice adds a complete cross-page answer for this predicate, the Summary built from work rules, answer revalidation before a follow-up edit, and Undo. [Fleet dashboard contract](../011-fleet-maintenance/contracts/dashboard.md)

## How the inference works

Send the model the user's latest request, recent conversation, active dashboard state, and a catalog of supported fields and operations. The model returns a typed dashboard edit, read-only query, trip or record lookup, or request for clarification. The API validates and authorizes the plan, resolves field IDs to allowlisted operations, and executes parameterized queries. Chat and UI updates share the same filter semantics.

For example, after a user asks for the count of trips ending at Market, “and on Friday?” can refine that count while preserving the dashboard's filters. Track the previous successful count separately from the dashboard state. Include its effective filters and offer the previous-count scope only when that context exists.

Declare each dashboard's field IDs, types, operators, and value-resolution rules in a versioned catalog. A new field using supported operators can be a catalog change. New operators and data interfaces can require executor changes. Put business-specific permissions and field mappings in the API.

For an assignee filter, use the approved people directory or data product to resolve a display name to a stable person ID. Share that lookup with the UI picker. Search within the viewer's authorized scope across all pages. The display names returned with a work-item page serve that page's labels. The assistant can send the name and the assignment scope for the API to resolve. Apply the resolved ID to the full authorized result set before returning a page. Ask the user to choose when multiple permitted people share a name. Keep names and IDs out of the adoption event.

## What the model comparisons showed

| Comparison | Result | What to reuse |
| --- | --- | --- |
| Microsoft Decision 1.1 vs. structured GPT-5.4-nano | 82/96 vs. 92/96 exact on common filters, with p95 inference of 0.32 s vs. 1.77 s | Decision was fast on bounded choices. Structured GPT handled more filter wording and supported a richer contract. |
| Direct nano vs. Decision routing to nano | 30/46 exact in both arms on messy conversations. The routed arm used 86 calls vs. 46. | A cheap first call adds overhead when most turns still need extraction. |
| Always route first vs. verify proposed edits only | Two-call nano scored 71/73 vs. 38/73 exact. Verification saved 25 calls and 0.77 s at p95. | A late veto can prevent an edit and still leave the user without an answer. |
| Full-catalog vs. compact nano router | 76/88 vs. 72/88 exact. A smaller catalog saved 267 median router input tokens and 14 ms of median router time. | Check actual latency and wrong edits before shrinking prompts. |
| Two-call nano vs. one-call GPT-5.6 Luna | 93/105 vs. 91/105 exact on the broader run, with one wrong edit each. Median inference was 2.83 s vs. 1.72 s. | One stronger model call can finish faster. Luna had eight throttled requests. Count scope and paging also needed a closer look. |
| Existing paging actions vs. explicit direction | 30/30 vs. 27/30 exact with one-call GPT-5.6 Luna and tighter count scope. | Keep the existing next/previous actions as the benchmark baseline. A repeated previous-page prompt moved forward three times with the explicit direction field. |

In the earlier direct-model replay, one-call GPT-5.6 Luna scored **100/105 exact**, with zero wrong edits, a 2.62-second inference p95, and about USD 0.066 in model tokens. All five misses came from a count follow-up that needed to use the current dashboard. Those misses blocked promotion under the critical-trial rule. Use one-call Luna as the candidate to test and full-catalog, two-call GPT-5.4-nano as the comparison. The first nano call classifies the intent. The second extracts a plan constrained to that intent. GPT-6 Luna tied GPT-5.6 Luna at 17/17 in the smaller single-call screen, with higher median latency and lower estimated token cost on that sample. The deployed pilot still uses its earlier inference path. [Direct-model replay](evidence.md#full-luna-replay-with-restricted-count-scope-and-existing-paging) · [Full experiment history](evidence.md)

The opt-in C# implementation now handles rankings, count comparisons, and flexible trip lookup alongside dashboard edits and counts. The hosted analytics eval scored 24/24 across five conversations and the earlier smoke suite replay scored 8/8 on the same revision. The expanded schema used about twice as many input tokens on the smoke cases. Keep measuring the contract cost as the catalog grows. [C# integration and analytics results](evidence.md#c-luna-rankings-comparisons-and-flexible-trip-lookup)

The expanded API then scored **16/16 on an independent holdout** and
**103/105 on the broader replay**, with zero wrong actions or API errors.
The two misses were repeats of the known count-scope issue. Compared
with the earlier direct Luna run on the same 105 cases, interpretation
p95 increased from 2.62 to 3.53 seconds and estimated token cost rose
from USD 0.066 to USD 0.126. The C# path used a larger schema and shorter
chat history. The pilot keeps its existing interpreter while the
candidate has critical misses. [Independent holdout and full C# replay](evidence.md#independent-luna-holdout-and-full-c-replay)

## How to decide whether it works at your company

Use representative work filters and permissions. Evaluate exact outcomes, wrong dashboard changes, critical cases, and read-only behavior before comparing latency and cost. The PoC gate required at least 90% exact outcomes, all critical trials correct, and zero unintended edits. Agree on the work release criteria with the team.

Pair fixed-input comparisons with complete conversations. Include independently written prompts, messy follow-ups, typos, repeated critical cases, and counts that temporarily use different filters. Use the same executor across model arms. Report provider errors and rejected plans in the as-run results and show held-out outcomes separately.

The PoC timing covers inference. For the work dashboard, measure acknowledgement, inference, data retrieval, and time until the result renders. Track usage by model and cost per correct turn. Progress updates while inference or data sync runs can be tested later once the team has measured where users wait.

## Adoption telemetry

Record a structured event when a filter or sort takes effect. Include the dashboard identifier, whether the user acted through the UI or chat, the operation, the field identifier, and the filter operator or sort direction. This lets the team answer questions such as how often people filter the due-date field through chat. Use Application Insights custom events where it is already the approved telemetry destination. [Application Insights custom events](https://learn.microsoft.com/en-us/azure/azure-monitor/app/opentelemetry-add-modify#send-custom-events)

Process user prompts to answer the turn and keep them out of stored telemetry and evaluation traces. Keep raw filter values, conversation history, model replies, and request and response bodies out of those records too. A text filter can be counted without saving its search terms. Use synthetic prompts for MLflow evals, and check transcript storage, automatic tracing, and request logging against the applicable rules before rollout.

## Fleet dashboard example

The personal PoC has a second chat-attached dashboard, Fleet maintenance. The synthetic data has service jobs with checklist steps and parts orders. Use it to test whether the existing work UI can attach a dashboard, track compound edits, and open detail while preserving the queue. The status rules and display design should come from the work data product and Figma.

Start with a read-only work slice. The backend needs scoped parent rows, related children, and a distinct assignee search covering the full authorized result set. When a user types a display name, resolve the name to stable IDs at the data boundary. Apply filters and sort before paging. Ask which person to use if more than one permitted person matches. Explicit “starts with” or “contains” may select every eligible match.

The model returns a single typed plan. For “Morgan Lee, latest due first, then open the first job,” the model can produce an assignee selector, sort, and relative open. Resolve the name and validate the operations in the API. Commit the new queue first, then open the selected job. The app can retry a failed detail request without rerunning the filter and sort. The work AI service can provide the plan through the same boundary. [Fleet dashboard contract](../011-fleet-maintenance/contracts/dashboard.md)

Log only committed operation, field, source, and approved operator or direction. Exclude prompts, names and IDs, search terms, and reply content. The PoC uses Cosmos to store those events. The same event fields can be used in Application Insights if approved at work.

The Fleet MLflow suite uses only synthetic conversations. It records exact action and state correctness, wrong actions, latency, and live usage. The expanded offline C# replay passed 76 of 76 turns with zero wrong actions using recorded plans. After two iterations, live Luna improved from 23 to 33 passes out of the original 35 turns, with wrong actions dropping from three to zero. It passed 6 of 12 fresh turns with two wrong actions. A separate 55-turn set authored and challenged by blind reviewers passed 35 turns with five wrong actions. The response reviewer also caught a misleading claim of access to an unavailable shop that the state checks passed. Keep owner-scope replacements, job-versus-child deadlines, and explicit shop-boundary replies in the work acceptance suite. [Fleet eval commands](../../e2e/maintenance-eval/README.md) · [Fleet evidence](../011-fleet-maintenance/evidence.md)

In the shop-boundary follow-up, Luna reports whether the request is within the active shop. The C# API stops outside-shop plans before applying a filter, substituting a local row, or fetching details. The existing API data-access checks still enforce shop authorization. Confirm both reply and state in the work acceptance tests. A fresh, independently authored 15-turn suite passed 14 turns on the first fix and 13 on the follow-up. Both runs passed the South count and detail checks. Both selected too many people when a first name was qualified by a team. The follow-up scored 38 and 41 exact passes in two frozen 55-turn runs, with 9 and 10 unavailable turns after rate limiting. The completed turns still exposed scope and deadline mistakes. [Live Fleet verification](../011-fleet-maintenance/evidence.md#shop-and-assignment-boundary-follow-up)

For assignee follow-ups, carry pending choices and the applied selection as separate state. A replacement keeps the assignment type and resolves the new person against the authorized people directory. A scope-only edit revalidates the current person IDs in the new assignment type. Keep “past its due date” separate from the primary status so a blocked item can still match an overdue filter. The focused live check exercises these together before running the frozen comparison and a blind holdout. Adopt the same assertions with work-owned fixture data, including both a safe clarification and a follow-up that must apply the edit. [Assignee and deadline evidence](../011-fleet-maintenance/evidence.md#assignee-and-deadline-verification)

The latest Luna revision passed 18 of 18 focused live turns, 54 of the unchanged 55, and 17 of 20 on the new independent holdout. One frozen turn retained the old assignment scope when the user supplied both a new scope and a candidate. The two wrong blind actions came from guessing what “behind” meant and reading “still relevant if it’s blocked” as “blocked only.” Check those patterns on work vocabulary before enabling assistant-driven edits. Verify the data product can distinguish its primary state from deadline flags and resolve all eligible assignees under the active engagement. [Latest Fleet verification](../011-fleet-maintenance/evidence.md#assignee-and-deadline-verification)
