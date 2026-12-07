# Feature Specification — Chat-attached dashboards v0.1

**Feature**: `001-chat-dashboard`

**Created**: December 4, 2026

**Status**: Core scope approved on 2026-12-04. Follow-up requirements for adoption and evals recorded below.

**Input**: Build a low-cost proof of concept to test before adapting it for work. Users start a conversation, attach a dashboard from a picker, and explore the same data through chat or direct controls. Use a realistic synthetic bike-share dashboard for the pilot.

## Clarifications

### Session 2026-12-04

- Q: Who should be able to use the hosted Azure pilot? → A: Only the project owner can sign in and use the first hosted pilot.
- Q: What monthly budget should we plan for, including Azure hosting, storage, and model usage? → A: Up to US$10 per month total.
- Q: How quickly should the hosted dashboard update after you send a chat request? → A: Target 2.5 seconds at warm p95, with 4 seconds at warm p95 as the highest acceptable result. Report cold starts separately.

## User Scenarios & Testing

### User Story 1 — Attach a dashboard to a chat (P1)

A pilot user starts a plain conversation and chooses a dashboard when they need one.

**Why this priority**: The dashboard is a workspace attached to a conversation. The picker gives future dashboard types a place to live.

**Independent test**: Start a new chat, open and close the picker, then attach **Bike-share trips**.

**Acceptance scenarios**

1. **Given** a new chat, **when** the user opens it, **then** the chat shows a message input and a **Dashboards** control.
2. **Given** a chat without a dashboard, **when** the user opens and closes the picker, **then** browsing alone leaves the chat without an attachment.
3. **Given** the picker is open, **when** the user selects **Bike-share trips**, **then** that chat receives the dashboard and shows the default widgets, filters, and first table page. Opening the same dashboard again restores its existing state.

### User Story 2 — Explore trips through chat and direct controls (P1)

A user can start with a suggested prompt, follow up in their own words, and fine-tune the view directly.

**Why this priority**: This tests whether chat is a useful way to drive a dashboard while keeping ordinary dashboard controls available.

**Independent test**: Open a chat with the default dashboard and get the same result once through chat and once through direct filters.

**Acceptance scenarios**

1. **Given** an attached dashboard, **when** the user chooses **Weekend rides**, **then** the composer gets an editable draft. Sending “Show weekend rides from downtown stations in June” applies the matching shared filters and reports what changed.
2. **Given** the same starting state, **when** the user applies June, downtown stations, and weekends through **Filters**, **then** the widgets, table, and active chips match the result from chat. Removing the **Weekends** chip updates the same dataset and resets the table to page one.
3. **Given** filtered results, **when** the user asks to sort by duration, go to page two, or switch the trend to bars, **then** the requested view changes. Summary widgets still represent all matching trips.
4. **Given** the dashboard is attached, **when** the user asks “Show me the busiest ones,” **then** the assistant asks what to rank or by which metric and keeps the current state while waiting for clarification.
5. **Given** the user sends a clear request that combines sorting and pagination, **when** it succeeds, **then** page two is drawn from the newly sorted results.

### User Story 3 — Inspect a trip (P2)

A user opens a trip from the table or asks the assistant to open it.

**Why this priority**: Opening a record tests whether the assistant can drive a specific interface action beyond changing filters.

**Independent test**: Open the same trip through its row control and an assistant prompt, then return to the table.

**Acceptance scenarios**

1. **Given** a trip appears in the table, **when** the user selects its trip ID, **then** the detail view shows the correct date, bike type, duration, distance, departure station and time, and arrival station and time.
2. **Given** there are trips on the current results page, **when** the user selects the **Open trip #…** suggestion, **then** it drafts a prompt using a trip on that page. Sending the prompt opens the same detail view as selecting that trip directly.
3. **Given** the details view is open, **when** the user closes it or returns to the dashboard, **then** the filters, sort, and page are preserved.

### User Story 4 — Move between chats and layouts (P2)

A user resumes the right dashboard and conversation after switching views or chats.

**Why this priority**: Chat and dashboard state are tied to the conversation, and the pilot spans phone and desktop browsers.

**Independent test**: Change Chat A's dashboard, open Chat B, then return to Chat A and toggle the layout.

**Acceptance scenarios**

1. **Given** Chat A has a transcript and a filtered dashboard, **when** the user opens a fresh Chat B and returns to A, **then** B starts on its own and A restores its transcript, dashboard, filters, sort, page, and chart display.
2. **Given** a wide laptop or desktop window, **when** the user expands chat or expands the dashboard and then returns to split view, **then** both surfaces restore their previous content and query settings. The chat remains usable in its full-width view.
3. **Given** a narrow iPhone viewport, **when** the user moves between chat, dashboard, and trip details, **then** each takes the available width, back controls restore the previous view, and the user can send a prompt while the keyboard is present.
4. **Given** a request in Chat A is still pending, **when** the user switches to Chat B before it completes, **then** the response and any resulting dashboard change stay with Chat A.

### Edge Cases

- An unrelated or unsupported prompt gets a short explanation of the available dashboard actions. A dashboard action sent before attachment guides the user to **Dashboards**.
- An invalid date range, an unavailable table page, or an unknown trip ID gets clear feedback. The last valid view is preserved.
- A valid filter with zero matches shows an empty result and leaves filters available to edit or clear.
- If a dashboard update fails, the app reports the failure and keeps the last successfully applied view. Users can retry from the originating chat or control. A successful retry retains the original source and suggestion attribution and counts once.
- The trip suggestion is hidden when the current page has zero trips. If an explicit trip ID exists outside the filtered results, the user can still inspect it without changing those filters.

## Requirements

### Functional Requirements

- **FR-001** — New chats MUST accept free-form messages and start without an attached dashboard. The **Dashboards** picker MUST provide at least the **Bike-share trips** template. Selecting it MUST attach one dashboard instance to the current chat.
- **FR-002** — The bike-share dashboard MUST show matching-trip count, average duration, active stations, and weekend share. It MUST include a weekly trend, station activity, day of week, ride duration, and bike type widgets, plus a paginated trip table. Weekly results MUST show the active date window.
- **FR-003** — Direct controls MUST support an inclusive date range, case-insensitive text matching on station, bike type, or trip ID, station or downtown grouping, weekday or weekend, a named day of the week, bike type, and minimum duration. Users MUST be able to remove individual active filters and clear them all.
- **FR-004** — The assistant MUST support the dashboard filter controls, table sort by duration in either direction, paging by number or by next and previous, selecting the trend's line or bar display, and opening trip details by ID, a departure or arrival station, an exact duration, or longest duration. The lookup inherits the active filters and uses any explicit station or duration criteria in its own query. It preserves the visible dashboard unless the user also requests a change. When no record or multiple records match, including a tie for the longest, the assistant MUST ask for clarification before opening a trip. Chat and direct controls MUST operate on the same dashboard state. Global filters MUST apply to every widget and the table. Sorting and pagination MUST affect table rows, with page and sort changes reusing the current summaries. The hosted table query MUST return at most one page of trip rows from storage. A follow-up that narrows the current view MUST preserve filters it does not change. Applying or removing a filter MUST return the table to its first page. Direct controls MUST include duration sorting in both directions, Previous and Next and a page-number control, and a line/bar chart toggle.
- **FR-005** — With a dashboard attached, the composer MUST indicate that users can ask about it. A small set of suggestions above the composer MUST include starter prompts and useful follow-ups based on the current view. Pills MUST fill an editable draft and wait for Send. Show **Weekend rides** when a dashboard is first attached with default filters. Offer contextual follow-ups only when applicable, such as **Next page** when another page exists and **Switch to bars** when the trend is a line. An eligible results page MUST offer an example that opens one of its trips.
- **FR-006** — The assistant MUST ask for clarification when a request has multiple plausible meanings. Successful replies MUST report the action applied. Invalid, unsupported, and failed actions MUST follow the feedback and state-preservation behaviors described in Edge Cases.
- **FR-007** — Trip details MUST be reachable both from the table and through chat. Both paths MUST show identical fields for the same trip, in a slide-out on wide screens and a dedicated view on narrow screens. When details open in the active chat, focus moves to the detail heading. On close, focus returns to the visible opening control or to the trip table heading if that control is unavailable.
- **FR-008** — Each chat MUST keep its own transcript and dashboard settings when switching chats. Layout changes, browsing the picker, and opening trip details MUST preserve those settings. Operations begun in one chat MUST stay scoped to that chat. Reload in the same tab MUST restore the active chat, transcript, unsent draft and its suggestion origin, and committed dashboard state, including layout and open detail. Reload MUST clear in-flight actions and show them as interrupted and retryable.
- **FR-009** — Wide windows MUST offer split view, full-width chat, and full-width dashboard. Narrow windows MUST offer separate screens with return controls. The demo MUST be usable on iPhone Safari and representative 14-inch laptop, 16-inch laptop, and desktop browser windows, including typing and sending on iPhone.
- **FR-010** — The pilot MUST record whether each successfully applied dashboard interaction began in chat or in a direct control. A chat prompt that started from a suggestion pill MUST remain attributable to chat. The pilot owner MUST be able to compare usage by source and action type. Retries and dashboard refreshes MUST avoid duplicate adoption counts. Adoption events MUST exclude raw prompt text and filter values. Keep recorded events throughout the PoC without automatic expiry or deletion.
- **FR-011** — The hosted pilot MUST allow interactive use only by the project owner. Anonymous visitors and other signed-in accounts MUST be denied application access. A dedicated non-interactive deployment identity may run authorized read-only smoke checks.
- **FR-012** — Chat MUST answer trip counts, list up to eight trips ranked by duration, and compare counts for two departure stations or weekdays versus weekends. Answers MUST identify the filters used and keep the dashboard state in place. Use the active filters by default. Named query criteria can override their corresponding filters in a separate read. Explicit full-dataset scope starts without dashboard filters. If a request explicitly says to use the current view and conflicts with its filters, ask for clarification. Questions about unsupported metrics MUST leave the view in place. A follow-up can open a numbered trip from the last ranked answer in the same chat.

### Key Entities

- **Chat session** — A conversation, its transcript, and its optional dashboard attachment.
- **Dashboard template** — A named dashboard a user can pick. Bike-share trips is the first.
- **Dashboard state** — The selected template, shared filters, table sorting and page, trend display mode, and selected trip.
- **Trip** — An identified ride with date, bike type, departure and arrival stations and times, duration, and distance.
- **Assistant action** — A requested change to dashboard state or a request to inspect one trip.

## Success Criteria

### Hosted ingress compatibility

The owner-only Azure pilot requires HTTP/2 for literal `QUERY`. The
December 6, 2026 owner approval limits this exception to the pilot. Record
HTTP/1.1 compatibility separately for a wider release.

### Measurable Outcomes

- **SC-001** — Starting from a blank chat, selecting **Bike-share trips** produces the default dashboard with 996 sample trips across six stations and 12 weeks. The preset has four summary cards, five charts, and one detail table.
- **SC-002** — The June downtown weekends demo returns 62 trips through either control path. After sorting by duration descending, page two starts with trip #698. Each summary and chart still uses all 62 trips. Removing the Weekends filter returns 186 June downtown trips and page one.
- **SC-003** — A June 1–14 date filter and a text match for Central return 26 trips through either control path. A zero-match filter shows an empty state and can be cleared.
- **SC-004** — Opening trip #984 from the table and from chat shows the same details, including a 70-minute classic ride from Market to Union. Closing details restores the previous dashboard state.
- **SC-005** — Complete the attach, filter, open-trip, and return-to-chat flow on each of four representative device or window classes. Verify both directions of chat switching and layout switching with the same state before and after.
- **SC-006** — The ambiguity, unknown-trip, and out-of-range-page scenarios each show appropriate feedback and leave the last valid dashboard state intact.
- **SC-007** — Apply the same filter once via the UI and once via chat. The pilot report shows one successful interaction from each source. Drafting a suggestion emits no event. A retry that first commits an eligible change counts once under the original ID. Replaying that event leaves the counts unchanged.
- **SC-008** — Before selecting a pilot model, compare a purpose-built typed decision model with a compact structured-output candidate on the same labeled cases. Report action correctness, clarification and no-change behavior, observed latency, and estimated usage cost. A candidate qualifies only with at least 90% overall correctness and every critical case passing.

- **SC-009** — Verify that the project owner can use the hosted pilot and that both a signed-out visitor and a signed-in account other than the owner are denied access. Verify the deployment identity can perform only the authorized read-only smoke checks.
- **SC-010** — Before provisioning, show that estimated total monthly costs for the owner-only pilot are within US$10 and identify how to check actual costs during the pilot.
- **SC-011** — Measure elapsed time from Send to the committed dashboard update on a representative connection with the app warm. Target a p95 of 2.5 seconds, with 4 seconds as the maximum acceptable warm p95 for the pilot. Measure cold starts separately.

## Assumptions and Scope Boundaries

- The pilot uses a deterministic synthetic bike-share dataset covering April 6 to June 28, 2026. The table defaults to eight trips per page. Ties when sorting by duration are ordered by trip ID so pagination is repeatable.
- v0.1 includes one dashboard attachment per chat and one available dashboard template. The demo requires state restoration within the same browser session. Cross-device sync is outside v0.1. Existing display presets are in scope. Widget creation, resizing, replacement, metric changes, and widget-specific data filters are deferred.
- The release target is a private repository under the user's GitHub account and a low-cost Azure pilot for the project owner. The local demo comes first. The pilot budget is US$10 per month total, including Azure infrastructure, storage, logging, and model usage. Review projected fixed and usage costs before provisioning and check actual spend during the pilot.
- The first local demo uses deterministic assistant responses. A small, repeatable eval harness is part of v0.1 and helps choose the real model for the cloud pilot. A dedicated eval platform and continuous evaluation of live user traffic are outside the pilot.
