# v0.1 local demo evidence

Verified December 4, 2026 against the Rust/Axum loopback server and React production
build with the deterministic stub and the checked-in synthetic bike-share fixture.
Local toolchain versions were Node 26.13.1, Rust 1.100.1 and Playwright 1.65.2.

| Check | Evidence |
| --- | --- |
| Build and quickstart | Frontend production build passed. The loopback smoke reported readiness, 996 trips and eight rows from literal HTTP QUERY, POST 405 with `Allow: QUERY`, and an empty adoption report on a fresh process. |
| Rust and TypeScript | 11 Rust unit and API integration tests and 7 TypeScript unit tests passed. |
| Chromium and WebKit | 31 Playwright cases passed. Three wide-viewport cases ran only in Chromium by design. API payloads matched OpenAPI 3.2, including the native QUERY operation. Both browser projects passed their automated accessibility scans. |
| Dashboard and chat | Attach and dismiss the picker in a blank chat. Verify four metrics, five charts, and 996 trips. Direct controls and the edited suggestion both gave 62 June downtown weekend trips. Sorting and paging put #698 first on page two. Removing Weekends gave 186 and reset to page one. June 1–14 plus Central gave the same 26 trips through both paths. |
| Trip details | Row and assistant paths opened the same #984 details, including Market to Union, Classic, and 70 minutes. Closing preserved the query and restored focus. Invalid, ambiguous, and failed requests preserved the committed view, including compound requests with a failed read. |
| Chat isolation | A late response stayed in its originating chat and left the active chat's focus and draft untouched. Same-tab reload restored the dashboard, layout, open detail, and unsent draft. An interrupted request stayed retryable. |
| Adoption | A manual filter and a suggestion-based chat filter each counted once. A failed attempt counted only on its first successful retry under the original interaction ID. Duplicate delivery kept totals unchanged. Counts and rates matched the chosen event window. |

## Rendered layout review

| Viewport or view | Evidence |
| --- | --- |
| Representative 14-inch laptop, 1280 × 800 | [Chromium split view](screenshots/split-1280.jpg) |
| Representative 16-inch laptop, 1512 × 982 | [Chromium split view](screenshots/split-1512.jpg), [expanded chat](screenshots/expanded-chat.jpg), [trip drawer](screenshots/wide-trip-details.jpg) |
| Desktop, 1920 × 1080 | [Chromium split view](screenshots/split-1920.jpg) |
| iPhone 15 profile, 393 × 659 CSS pixels | [WebKit chat](screenshots/iphone-webkit-chat.jpg), [dashboard](screenshots/iphone-webkit-dashboard.jpg), [trip details](screenshots/iphone-webkit-trip-details.jpg) |

The wide-window flows exercised both expansion directions and keyboard open,
close and focus restoration. The iPhone-sized WebKit flow exercised chat entry,
Send, navigation and return controls. **Physical iPhone Safari and its software
keyboard remain unverified.** On a device, load the app from a trusted HTTPS origin,
focus the composer, type a dashboard request, and tap Send with the keyboard
still open. Verify that the response applies and the user can return to chat after
opening and closing a trip.

To reproduce, run the [quickstart](../quickstart.md). To regenerate the screenshots
after installing the locked dependencies and both browsers, run from the repository root:

```sh
DEMO_EVIDENCE_DIR="$PWD/specs/001-chat-dashboard/evidence/screenshots" \
  npm --prefix e2e run test -- responsive-workspace.spec.ts
```
