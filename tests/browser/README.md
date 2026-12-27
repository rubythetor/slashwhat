# Local browser regressions

These tests launch isolated headless Chrome profiles and serve `src/` on a temporary
loopback port. They do not use a signed-in browser or contact a live site.
Playwright is optional test tooling, not an application dependency:

```sh
npm install --prefix /tmp/slashwhat-browser-check --no-audit --no-fund playwright@1.56.1
PLAYWRIGHT_MODULE=/tmp/slashwhat-browser-check/node_modules/playwright/index.mjs BROWSER_CHANNEL=chrome node --test tests/browser/editor.spec.mjs
```

Requires installed Google Chrome. The suite checks real pointer event ordering,
one-click actions after editing, editor switching, keyboard traversal, section
collapse focus, menu dismissal, and Notes save/cancel focus. Run the dependency-free
unit suite and coverage gates separately with `sh ci/test-coverage.sh`.

After building, set `TEST_SITE_ROOT=dist` to run the same interactions against
production bundles. File-picker coverage verifies selection after window focus
returns and cancellation without losing the current plan.

The local server applies the shipped CSP. Analytics endpoints are fulfilled with
local mock responses to verify injection/reporting permission without telemetry.
