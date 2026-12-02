# Sprint 1 authentication checks

## Task 4.4 workshop checks

`npm run test:load:workshop --prefix backend/api` runs bounded map reads and two competing allocations. It requires k6, a separately started API at `http://127.0.0.1:3199/v1`, and `DISPOSABLE_TEST=yes`. Set `WORKSHOP_TABLE_FIXTURE` to a private JSON file containing `manager` (login role, identifier and password), `termId`, `tableId`, and two distinct `projectIds`. Prepare these in an isolated migrated test database: the table must be empty with capacity one and both projects must be eligible, unassigned and at revision -1. The test leaves one assignment in that disposable database. Never point the API at a shared or development database. The fixture preflight cannot independently verify which database the API uses; verify the API process connection before running. Do not use the reset helper below for Task 4.4.

Run from the repository root. Integration tests require an already migrated, disposable PostgreSQL database via `TEST_DATABASE_URL` (name must contain `_test`). They truncate test accounts and must never point at a user database or run concurrently against the same database.

- `npm run test:sprint1 --prefix backend/api`: real PostgreSQL API, repository invariants, concurrent single-use tokens, role permissions, safe errors, mail retry/encryption, rate limiting. Minimum 90% statements, branches, functions and lines over the source listed in `backend/api/jest.sprint1.config.cjs`.
- `npm run test:sprint1 --prefix tools/frontend-quality`: actual web/native account components and session providers, with native OS/UI boundaries mocked. Minimum 90% per shared/web/native source group; exact ownership is in `tools/frontend-quality/sprint1-scope.mjs`.
- The broader frontend baseline remains available through the existing coverage command. A Sprint 1 score is not an overall application score.

## Capacity runs

Set `TEST_DATABASE_URL` to a dedicated local database ending in `_test`, prepare its migrations, then run:

```powershell
node backend/api/test/load/prepare-auth.cjs --reset-disposable
$env:AUTH_USERS_FILE = (Resolve-Path .local/sprint1-capacity-users.json).Path
$env:API_URL = 'http://127.0.0.1:3199/v1'
$env:LOAD_PROFILE = 'sustained'
k6 run --summary-export .local/auth-sustained.json backend/api/test/load/auth-capacity.k6.js
$env:LOAD_PROFILE = 'spike'
k6 run --summary-export .local/auth-spike.json backend/api/test/load/auth-capacity.k6.js
```

Start the normal API build on port 3199 using that same disposable database. Never reuse the user-facing API process. Fixture passwords are random and saved only in ignored `.local`.

Profiles: `concurrent` = 37 simultaneous sessions once; `sustained` = 37 looping sessions for 45 seconds with a 10-second think time; `spike` = 74 simultaneous sessions once (`BURST_USERS` optionally selects 111, 148 or 222). `stress` ramps 18 → 37 → 74 → 111 → 0 over 90 seconds. `soak` runs 37 sessions for five minutes. The first 37 fixtures are 30 students, five supervisors, one workshop manager and one department head. Each iteration checks login, own identity/role, token rotation and logout. Thresholds: zero failed checks, zero HTTP failures and login p95 under two seconds.

These local runs use `NODE_ENV=test`, retaining the application's test-mode throttle of 1000 requests/minute rather than production's 60 per route/IP. The API integration suite separately checks real 429/Retry-After enforcement with a short test budget. These measurements are not a production capacity or maximum-user guarantee; the five-minute soak is not an hours-long endurance proof. Do not run database integration suites during a capacity run; their test fixtures are destructive within the disposable database.

## Recorded local results — 2026-11-29

- Backend Sprint 1: 92 passing tests; 98.67% lines, 92.73% branches, 99.07% functions before the shared-client-only change.
- Sustained: 185 complete sessions, 740/740 checks, no HTTP failures, login p95 431 ms.
- Spike: 74 complete sessions, 296/296 checks, no HTTP failures, login p95 about 1.02 s.
- Shared-client stale `/auth/me` regression: the new logout-race assertion failed before the epoch check and passed after it. Existing behavior tests added in this change are regression tests; this red/green evidence applies specifically to the new race fix.

Physical iPhone and real SMTP delivery were not rerun by the automated component suite. Native component tests mock OS primitives and SecureStore; they do not establish device layout, keyboard or Keychain behavior on hardware.

## Additional heavy checks

- `LOAD_PROFILE=stress` and `LOAD_PROFILE=soak` use `auth-capacity.k6.js`. Use different `--address` ports when running multiple k6 processes concurrently; this is the k6 control API, not the application API.
- `auth-abuse.k6.js` requires `ABUSE_API_URL` pointing at a separate, fresh API process with the normal 60/minute throttle (`NODE_ENV=development`). It sends 60 rejected passwords, checks that five more requests receive 429 with Retry-After, waits 61 seconds, then checks recovery. Expected 401/429 responses are explicitly classified; the test never accepts a wrong password.
- `auth-ui.browser.cjs` uses the existing mobile Playwright dependency and installed Chrome via optional `BROWSER_EXECUTABLE`. Set `WEB_E2E_URL`, `MOBILE_E2E_URL` and `AUTH_USERS_FILE`. Run it while k6 is active against the same disposable API. It opens two desktop web and two Expo Web contexts sharing one test account, verifies independent refresh sessions, reload, navigation, offline restore/Retry, device-specific logout, interrupted login and a real 15-second login timeout followed by manual retry. Uncaught page exceptions fail the test. Browser results go to ignored `.local/sprint1-ui-under-load.json`.
- `monitor-auth.cjs` requires `TEST_DATABASE_URL` and `API_TEST_PID`; `MONITOR_SECONDS` defaults to 330. It samples process memory/CPU and database connection/idle-transaction counts every five seconds. Output goes to ignored `.local/sprint1-soak-resources.json`. Windows uses PowerShell process counters; Linux/macOS use `ps` for RSS.

The browser suite exercises Expo Web, not physical iOS. A successful HTTP load test does not establish layout/accessibility on a phone, and successful bounded load does not identify the system's absolute maximum throughput.

## Extended local results — 2026-11-29

- Gradual stress, up to 111 VUs over 90 seconds: 497 completed sessions, 1988/1988 requests/checks successful; login p95 99.26 ms. Each VU has a ten-second think time; this is not 111 uninterrupted login requests at once.
- Five-minute soak at 37 VUs: 1110 completed sessions, 4440/4440 requests/checks successful; login p95 174.38 ms. Sixty resource samples over about 315 seconds showed API RSS approximately 161.3 → 163.7 MiB (transient peak 239.3 MiB), at most nine database connections (including the separate abuse API), and zero idle-in-transaction connections. This short observation does not prove absence of every possible memory leak.
- Browser UI checks ran during actual k6 stress and again during soak: four independent contexts (two desktop web, two Expo Web) sharing one disposable account. Login, reload, navigation, offline restore/retry, per-device logout, interrupted login and fifteen-second timeout recovery passed. Zero uncaught page exceptions were observed. End-to-end dev-server page loads are separate from API latency.
- Normal-throttle abuse test: 66/66 checks, including 60 unauthorized passwords, five expected 429 responses with Retry-After, and a 401 after the 61-second cooldown. No wrong password was accepted.
- Simultaneous burst at 111 users: 444/444 requests successful, login p95 1.46 s; the two-second target passed.
- Simultaneous burst at 148 users: 592/592 requests successful, login p95 2.05 s; **latency threshold failed**.
- Simultaneous burst at 222 users: 888/888 requests successful, login p95 3.11 s; **latency threshold failed**.

The burst failures are intentionally retained. They bracket a tested local latency limit rather than proving a universal user capacity. No throttle limits or password hash costs were reduced to manufacture a passing result.

- Final backend Sprint 1 rerun after the four-device reset acceptance scenario: 93/93 tests passed; coverage remains 98.67% lines, 92.73% branches and 99.07% functions.
