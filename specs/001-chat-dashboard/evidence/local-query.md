# Local HTTP QUERY verification

The setup probe passed in Playwright Chromium and iPhone-sized WebKit. Each browser
sent a literal `QUERY /api/dashboard` with the complete JSON body to the local Axum
server on the same origin. Axum returned the body with `Cache-Control: no-store` and
rejected POST on the dashboard path with 405 and `Allow: QUERY`.

From the repo root, with the pinned dependencies and browser engines installed, run:

```sh
npm --prefix e2e run test -- query-method.spec.ts
```

The dashboard integration reruns this check against the fixture-backed endpoint.
