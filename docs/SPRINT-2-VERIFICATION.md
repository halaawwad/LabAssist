# Sprint 2 verification

Status: in progress. These gates are explicit owned-code scopes, not coverage of every screen or every repository file.

## Repeatable checks

- `npm --prefix backend/api run test:sprint2`: isolated PostgreSQL integration tests and unit tests for project work, department allocation, finance and purchase extraction. Requires a local disposable `TEST_DATABASE_URL` ending in `_test`. The harness truncates its test database.
- `npm --prefix tools/frontend-quality run test:sprint2:web`: shared project-work hooks and web department-group, task, finance and purchase components.
- `npm --prefix tools/frontend-quality run test:sprint2:native`: native project details, task/issue forms, finance and purchase components. OS components are mocked; this is not a physical iPhone test.
- Each configuration enforces 90% global lines, statements, functions and branches in its declared scope. Individual files may be below the aggregate threshold.

## Recorded local results, 2026-11-30

| Gate                      | Tests |  Lines | Branches | Functions | Statements |
| ------------------------- | ----: | -----: | -------: | --------: | ---------: |
| Backend                   |    75 | 98.94% |   90.41% |    98.26% |     97.36% |
| Web/shared                |    90 | 98.24% |   90.06% |    96.72% |     97.46% |
| Native project components |    38 | 97.73% |   93.03% |    93.26% |     96.34% |

Existing regression suites also passed: student web 127 tests, mobile 92 tests. Mobile TypeScript check passed.

The obsolete purchase-analysis failure regression was run red before adding the epoch guard, then green with the correction. This is specific red/green evidence; it does not establish that historical tests were written with TDD.

## Real browser evidence

The isolated department scenario created groups from the web and Expo Web, assigned two supervisors, refused unconfirmed student transfers, confirmed transfers in both directions, checked dated membership history with one active membership in PostgreSQL, and observed a student's saved project details from a teammate's other client.

The harness is `backend/api/test/e2e/project-groups.browser.cjs`, run from the repository root with `DISPOSABLE_TEST=yes` and the dedicated local test database. Prepare its random identities using `backend/api/test/e2e/prepare-sprint2.cjs --reset-disposable`; this is destructive only to the explicitly selected disposable database. Fixture passwords and browser artifacts stay under ignored `.local/`.

The cross-client harness `backend/api/test/e2e/project-cross-client.browser.cjs` also passed: web task creation appeared on teammate mobile, teammate task changes were blocked, mobile created and completed an own task visible on web, issue resolution required an explanation, a web BOM part was purchased on mobile, and voiding that purchase restored the shared budget while retaining history.

A separate browser probe rendered the real persisted project budget and expense history in student web and Expo Web while the workload was running, with no page JavaScript errors. This probes loading during concurrency, not every UI interaction.

## k6 workload

`backend/api/test/load/project-work.k6.js` uses 30 students, five supervisors, one head and one workshop manager. It creates 15 isolated groups, reads projects, creates/completes tasks, records purchases, retries identical purchase requests and verifies budget arithmetic. It checks supervisor project visibility, forbidden supervisor finance access and forbidden workshop student-workspace access.

Required environment: `API_URL` (explicit local `/v1` URL), `DISPOSABLE_TEST=yes`, `SPRINT2_USERS_FILE` (ignored random fixture JSON), `PURCHASE_DATE` (`YYYY-MM-DD`). `LOAD_PROFILE` is `concurrent`, `sustained` (45 seconds) `soak` (five minutes), or `stress` (37 to 74 to 111 virtual clients, reusing the 37 identities). Do not run integration tests that reset this database during a browser/load run.

The first 37-user concurrent run passed 371 checks and 275 requests, with zero unexpected HTTP failures and request p95 of 125.9 ms. The five-minute 37-user soak passed 8,693 checks and 5,813 requests with zero unexpected HTTP failures; request p95 was 95.33 ms. A final concurrent rerun after making the purchase date configurable passed 341 checks and 245 requests (existing groups reused), p95 97.8 ms. Performance measurements are specific to this local environment and workload.

## Remaining before full Sprint 2 sign-off

- Expand the scope to remaining department group presentation and workspace adapters; native project details and purchase components are now included.
- Stale budget edits and offline save recovery now passed in both clients through `backend/api/test/e2e/project-conflicts.browser.cjs`: stale writes were rejected without losing typed values, explicit reload recovered the latest version, and offline saving wrote nothing.
- Longer resource/GC observation is still required before making any memory-leak claim. A 45-second monitored run passed 1,013 requests with zero HTTP errors and p95 101.67 ms. Eleven resource samples observed at most 17 database connections and no idle transactions; working set rose from about 103 MiB to 149 MiB. The bounded stress run reached 111 virtual clients reusing 37 identities, passed 3,153 requests and 4,707 checks with zero failures (p95 15.42 ms). This is not 111 distinct accounts or a measured maximum capacity.
- Current backend/web/native 90% gates are wired into CI, and Sprint 1 plus role baselines were rerun locally. All 19 GitHub checks passed at commit `5e35205`; later commits require their own check results. Sonar report paths include the scoped Sprint 1 and Sprint 2 reports; publishing remains unverified.
- Physical iPhone validation and Sonar publication remain separate evidence requirements.
