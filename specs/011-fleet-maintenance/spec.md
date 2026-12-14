# Fleet maintenance dashboard

**Feature branch** `011-fleet-maintenance`

**Created** December 13, 2026

**Status** Draft

**Scope** A second preset dashboard for exploring a fictional bike fleet's maintenance backlog in chat.

## Clarifications

### Session 2026-12-13

- Q: Which work belongs in My priorities? → A: Accessible work with an unfinished action assigned to the current person that they can take to prevent or resolve a delay. The assignment can be on the job, a checklist step, or a parts order. All accessible work covers the full visible backlog. Parts orders carry an explicit priority in addition to their due date.
- Q: Which comes first when the recorded order priority and the job deadline point to different work? → A: In My priorities, the earlier deadline takes precedence. The recorded priority breaks ties between equally urgent actions.
- Q: When does an outstanding dependency make a job Blocked? → A: Only when the dependency prevents further required work. If work can still proceed and the deadline is threatened, use At risk. Waiting on me is an editable chat suggestion for work that needs the current person's action.
- Q: How should a job that is both blocked and overdue appear in the dashboard? → A: Count it under Blocked only, add an Overdue badge to its row, and include it when the user filters for overdue work.
- Q: How many rows should My priorities show for a job with multiple personal actions? → A: Show one row per job, led by its highest-ranked action. The slideout shows the other actions.

## User Scenarios & Testing

### User story 1. See what needs attention (P1)

As a fleet coordinator, I want to see my priorities and all the maintenance work I can access so I know what to act on and who is handling the rest.

The main view shows status counts, a short **My priorities** section, and a full **All accessible work** queue. A fictional sign-in profile determines my assignments and which jobs I can see. My priorities shows jobs that need me to take an unfinished action to prevent or resolve a delay, with the action named alongside the job.

**Independent test**

Attach Fleet maintenance to a new chat as Alex Rivera. Check the status cards and both queues against the expected results for that profile.

1. Given a job owned by Morgan Lee is due tomorrow and an unfinished battery order assigned to Alex is needed to finish it, when Alex opens the dashboard, then the job appears in both sections and My priorities names the battery order.
2. Given another job is outside Alex's access, when Alex opens the dashboard, then that job contributes zero rows and zero counts and cannot be returned by search or chat.
3. Given Alex has zero active priorities, when Alex opens the dashboard, then My priorities shows an empty state and All accessible work remains available.
4. Given Fleet maintenance is attached to one chat and Bike-share trips to another, when the user switches chats, then each chat restores its own dashboard, filters, and sorting.
5. Given Alex owns a job and the only remaining action is an order assigned to Morgan, when Alex opens the dashboard, then the job appears in All accessible work and shows who it is waiting on. It appears in My priorities only if Alex has a separate unfinished action that can prevent or resolve a delay.
6. Given Alex's last actionable assignment on a job is completed, when the dashboard refreshes, then the job drops out of My priorities and remains in All accessible work.
7. Given two unfinished parts orders assigned to Alex can each hold up their job, when Alex uses the default My priorities order, then the Normal order for the job due tomorrow appears ahead of the High order for the job due next week, assuming neither order has an earlier deadline. If their effective deadlines are the same, the High order appears first.
8. Given two actions on Bike 42 could hold up the job and are assigned to Alex, when Alex opens My priorities, then Bike 42 occupies one slot. The row shows the highest-ranked action, and the slideout shows both.

### User story 2. Filter or sort the work from the dashboard or chat (P1)

As a coordinator, I want to find jobs based on anything the dashboard shows and sort the queue by any listed column so I can review work from different angles.

**Independent test**

Apply identical filters and sort order first through dashboard controls and then through chat. Compare the counts, ordered job IDs, and displayed controls.

1. Given multiple jobs are due in the same week, when the user filters to jobs assigned to Morgan and sorts by due date, then the queues reflect both choices and preserve that order across pages.
2. Given a selected status card or a child-record filter, when the user changes the sort column, then the filter stays applied and the counts still reflect the matching accessible jobs.
3. Given no matching jobs, when the user clears one filter, then only that filter is cleared and any remaining filters and sort still apply.
4. Given a job with an open battery order assigned to Morgan and a completed checklist step assigned to Casey, when the user filters for open parts orders assigned to Casey, then the job is excluded. Both conditions must match the same parts order.
5. Given an ordered queue and a chat request to reverse the sort by assignee, when the request succeeds, then the queue and its visible controls reflect the descending order.
6. Given the same status filter is applied once through a dashboard control and once through chat, when an operator reviews adoption events, then both events identify the status field and distinguish the source. A successful due-date sort identifies the field and direction. No event contains the user's prompt or typed filter value.
7. Given accessible jobs have parts orders with different recorded priorities, when the user filters to High and sorts by parts-order priority, then both sections include only eligible jobs with a matching High order. The slideout displays each order's recorded priority.
8. Given Morgan Lee is assigned to a checklist step on one accessible job and owns another, when the user says "Show work assigned to Morgan Lee" or selects Morgan Lee from the Assignee control, then both paths return the same two jobs. A request for “parts orders assigned to Morgan Lee” matches only assignments on parts orders.
9. Given two eligible people share a display name, when the user asks in chat to filter by that name, then the assistant asks the user to choose using approved labels. The existing filter stays in place until the user chooses.
10. Given the first ten visible jobs have no Morgan Lee assignment, but 100 accessible jobs later in the list do, when the user searches for Morgan Lee in chat or the Assignee picker, then both paths find Morgan Lee and return the first page of the same 100 matching jobs. A matching name from an inaccessible shop does not appear in results or clarification choices.
11. Given the accessible shop has Morgan Lee, Morgan Taylor, and Casey Morgan, when the user explicitly asks for everyone whose display name starts with “Morgan,” then both first-name matches are applied. When the user asks for everyone whose display name contains “Morgan,” all three matches are applied. Jobs with multiple matching assignees appear once.
12. Given a user is on a later page and successfully changes a filter or sort, when the results arrive, then the dashboard shows page one with the other filters preserved. The same rule applies in chat. A failed change keeps the prior page and view.

### User story 3. Understand why a job is blocked (P1)

As a coordinator, I want to see a job's checklist and parts orders so I know why it needs attention and who can help.

**Independent test**

Open the slideout for a job whose checklist is complete while a required parts order is still open. Verify the status, reason, dates, and people from the fixture.

1. Given Bike 42's independent checklist steps are complete and the open battery order prevents the final safety test, when the user opens the job, then the slideout shows Blocked and identifies the battery order, its assignee, and its due date.
2. Given two jobs match a chat reference such as "open the battery one," when the assistant cannot identify a single job, then it asks which job to open and leaves the current selection intact.
3. Given a job's last required dependency is fulfilled in a later fixture snapshot, when the dashboard is refreshed, then the old blocker disappears from the slideout, queue, and status counts.
4. Given a job is currently open, when the user closes its slideout, then the filters, sort, and queue position are preserved.
5. Given Bike 42 is due tomorrow and the required battery is still outstanding while an inspection can proceed, when the user views the job, then it shows At risk. It changes to Blocked if the inspection finishes and the battery still prevents further required work.
6. Given Bike 42 is blocked and its due date has passed, when the user opens the dashboard, then the job counts under Blocked and displays an Overdue badge. Applying the Overdue deadline filter through either the dashboard or chat returns that job alongside other matching overdue jobs.
7. Given a user asks to filter, sort, and open the first job in one message, when the updated queue succeeds but that job's detail request fails, then the updated queue stays applied and the assistant reports that it could not open the job. When the filter is still ambiguous, neither the filter nor the sort changes.

### User story 4. Ask what to work on next (P2)

As a coordinator, I want a short answer grounded in the current queue and the option to open a job when I choose to investigate.

**Independent test**

Ask "What should I focus on?" followed by "Open the first one." Verify the answer and which job opens.

1. Given Alex has work due today and a blocked job whose only remaining action belongs to Morgan, when Alex asks what to focus on, then the assistant highlights Alex's actionable work. A question about all blocked work can still include the job waiting on Morgan.
2. Given the queues are filtered, when the user asks “Which of these are overdue?”, then the assistant answers within the current view and preserves the applied filters and sort.
3. Given the previous answer identified a specific job, when the user says “Open that one,” then its slideout opens and the queue stays in the same state.
4. Given the user chooses the Waiting on me suggestion, when the suggestion is selected, then it fills an editable prompt that asks which jobs need their action and what to do next. Sending it returns only qualifying personal actions within the active view.

### Edge cases

- An unassigned job or a job without a due date remains visible in All accessible work. Both missing values can be filtered and sort after known values in either direction.
- Jobs with the same sort value keep a stable order across pages. A due date of today counts as due soon until the date changes in the dashboard's time zone.
- A job can be blocked and overdue at the same time. It contributes only to the Blocked status card, displays an Overdue badge, and matches the Overdue deadline filter.
- A shared display name, an unknown name, or a failed assignee lookup leaves applied filters in place. Chat asks for clarification when it can offer eligible matches and otherwise explains that it could not resolve the name.
- A successful query with zero matches shows an empty result with the active filters visible. A failed or cancelled update keeps the last successful view. A newer request supersedes an older request, and the older result cannot replace the newer view.
- A job with multiple qualifying actions appears once in My priorities and identifies the actions that qualify it. A completed assignment or an action that the assignee cannot start yet does not qualify on its own.

## Requirements

### Functional Requirements

- **FR-001** Users can choose Fleet maintenance from the existing Dashboards picker. A new chat starts without a dashboard. Each chat owns one attached dashboard and its filters, sort, and selected job. Bike-share trips remains available in the same picker.
- **FR-002** The dashboard shows status cards above **My priorities** and **All accessible work**. My priorities lists accessible jobs with an unfinished action assigned to the current person that they can take to prevent or resolve a delay. The assignment can be on a service job, checklist step, or parts order. All accessible work includes every job the person can view, including other people's work, unassigned jobs, and completed jobs, subject to the active filters.
- **FR-003** Both queues show job and bike identifiers, title, headline status, due date, assignee, and who or what it is waiting on. The main table also shows progress through the checklist and parts orders. My priorities shows one row per job and names its highest-ranked qualifying action and due date when available. The slideout shows the remaining actions, each child's type, title, status, assignee, due date, and whether it is required. A parts order also shows its recorded priority. These fields are available for filtering and sorting where displayed.
- **FR-004** Every stated data field in the queues and child lists supports a type-appropriate filter. Text supports a text search, categorical fields support value selection, dates support ranges, counts support numeric comparisons, and optional values support a missing-value filter. The main queues can also filter by child fields. Multiple conditions on one child type must match the same child record.
- **FR-005** Every data column in each queue and child list supports ascending and descending sort. Sorting applies to the full matching set before pagination. Each queue or child list has one active sort at a time and a stable fallback order. My priorities shows the first five matching jobs with qualifying personal actions, using the active sort when it applies to both sections.
- **FR-006** The cards, queues, and chat answers share the same permissions and active filters. A status card counts jobs matching the other active filters and selecting it applies its headline status filter. Counts cover all accessible matching jobs regardless of table page or sort order. The Overdue deadline filter includes all unfinished jobs past their due date, including jobs whose headline status is Blocked.
- **FR-007** The dashboard provides one headline status per job using the draft rules below. The queue and slideout show the due date and the reason behind the status, including any incomplete required steps or orders.
- **FR-008** Users can filter, clear filters, sort, and open jobs through both UI controls and chat. Both paths use the same field and sort definitions. Read-only questions preserve the current dashboard state. Chat confirms a change after it takes effect. If one request changes the queue and opens a job, apply the queue only after its filters and sort resolve and the query succeeds. Then resolve the job from the updated queue. A detail failure leaves that queue in place and reports the failure so the user can try again. The Waiting on me suggestion fills an editable prompt about actions assigned to the current person.
- **FR-009** The dashboard uses fictional bikes, people, and service records. Users can inspect the records and their dependencies. Changes to job ownership, deadlines, checklist completion, and parts orders are outside this feature.
- **FR-010** Users can move between chat, the queues, and the slideout on a narrow screen. Wide screens support split view and full-width views. The assignee picker can be searched, browsed, selected, and dismissed by keyboard. Opening the slideout moves focus into it. Closing it returns focus to its opener when available.
- **FR-011** The product records an adoption event after a filter or sort change takes effect. Each event identifies the dashboard, the source (`ui` or `chat`), the operation, the affected field identifiers, and the applicable filter operators or sort direction. An interaction that fails, asks for clarification, or leaves the view as it was contributes zero applied-change events. Retrying event delivery counts the original interaction once.
- **FR-012** Adoption events contain only approved structured metadata. User prompts, conversation history, model replies, request and response bodies, and raw filter values stay out of collected logs, traces, and reports. A text search contributes the field and operator without its search terms. Live user prompts are excluded from stored evaluation traces and datasets. Replay uses synthetic cases.
- **FR-013** Users can choose a person by display name in the UI or ask for that person by name in chat. The picker displays searchable names from eligible assignments across the authorized shop scope, including people absent from loaded rows. Both paths apply stable person identifiers and filter the full accessible result set before pagination. The general Assignee filter matches assignments on the job or either child type and shows each matching job once. Filters scoped to checklist steps or parts orders match only the named type. Suggestions and clarification choices use permitted people and approved display labels. If “Morgan” matches several people, the assistant asks which person and preserves the current view. An explicit group request using “starts with” or “contains” applies every distinct eligible ID matching that case-insensitive condition. The picker also supports explicit group selection. An empty search keeps the current filters and reports that no assignees matched. Adoption events record the assignee field without names, search terms, or person identifiers.

### Key Entities

| Entity | Meaning |
| --- | --- |
| Service job | Parent record for getting a bike ready for service. Has a bike identifier, title, owner, due date, access scope, and derived status. |
| Checklist step | Child record for work on one job, such as inspection or repair. Has a status, assignee, due date, and required flag. |
| Parts order | Child record for something the job is waiting to receive, such as a battery. Has a status, assignee or supplier, due date, recorded priority, and required flag. |

A service job can have zero or more checklist steps and parts orders. Each child belongs to exactly one job. Assignees can differ across the parent and children. Each fictional person has a stable identifier and a display name. Two people may share a name. Use an approved distinguishing label, such as a fictional team name, when the user needs to choose between them.

### Draft status and priority rules

The first matching rule supplies the headline status.

| Status | Rule |
| --- | --- |
| Complete | The job is marked complete and its required children are complete or fulfilled. |
| Blocked | An unmet dependency stops further required work on the job. |
| Overdue | The job is active and its due date is before today. |
| At risk | Required work can still proceed, but a dependency threatens the job deadline. In the draft, a required dependency still open when the job is due within two calendar days, or scheduled to finish after the job deadline, signals that risk. |
| Due soon | The active job is due today or within two calendar days. |
| On track | Any other active job. |

All accessible work defaults to Overdue, Blocked, At risk, Due soon, On track, then Complete. A blocked job past its due date ranks with the overdue jobs and still shows Blocked. Use nearest due date and then job ID within a priority group. A user-selected sort takes precedence over the default order.

For the draft, an unfinished action can qualify for My priorities when it is ready to act on and either needs attention by its own due date or is required to keep an urgent or blocked job moving. The current due-soon window is two calendar days. Parts orders carry a fictional recorded priority of High, Normal, or Low.

My priorities defaults to the earliest deadline that the action needs to meet. Use the earlier of its own due date and the job due date when the action can hold up that job. Sort equal deadlines by recorded priority, then use the job identifier for a stable order across jobs. Put undated actions after dated ones. While My priorities groups by job, each job's highest-ranked qualifying action determines its position in that section.

## Success Criteria

### Measurable Outcomes

- **SC-001** In the reference fixture, every service job contributes to exactly one status card. A blocked job past its due date counts only under Blocked, shows an Overdue badge, and matches the Overdue deadline filter. Both queues and the slideout show the expected assignee, due date, and status for every visible job.
- **SC-002** In a comparison covering at least one ordinary and one boundary case per supported field type, equivalent dashboard and chat filters return the same job IDs. Ascending and descending sorts for every listed column produce the expected full result order.
- **SC-003** Every critical evaluation case passes. These include access boundaries, a personal child assignment on someone else's job, removal of a completed or non-actionable assignment from My priorities, an at-risk job becoming blocked when further work stops, overdue blocked work, duplicate assignee names, explicit prefix and contains groups, finding assignees absent from the loaded page, and read-only answers that preserve the view. No critical case reveals an inaccessible job or changes the wrong view.
- **SC-004** A reviewer can identify their top job, find what it is waiting on, and name the responsible person or supplier within one minute on both a phone and a laptop.
- **SC-005** The demo “Show my blocked jobs due this week, sort by due date, and open the first one” ends on the expected job. The cards, queues, and slideout remain consistent with its filters. With a simulated detail failure, the same filter and sort remain applied and the assistant reports the failed open. An unresolved filter leaves the whole previous view intact.
- **SC-006** A verification run applies four distinct changes, one filter and one sort through each source, then tries a failed change and retries event delivery. Exactly four applied-change events are recorded with the expected fields and sources. A unique synthetic marker entered both in chat and as a direct text filter is absent from the collected runtime events, logs, traces, and their exports. Synthetic evaluation artifacts contain only their dedicated test cases and do not ingest application traffic.

## Assumptions

- Fleet maintenance extends the existing dashboard picker. The constitution and current chat behavior apply.
- The status set, two-day threshold, and default priority order are proposed PoC rules. They can be revised during clarification before planning.
- Status cards reflect other filters while keeping all status counts visible. Both main queues share filters and job sort. Child lists can be explored independently in the slideout.
- The reference dataset includes two fictional viewer profiles with overlapping access and at least one job exclusive to each profile. The dated eval fixture uses a fixed reference day.
- The initial feature explores preset charts and queues with synthetic data. Editing work records and changing dashboard layout or metrics are separate features.
