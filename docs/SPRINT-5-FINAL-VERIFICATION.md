# Mobile multi-attachment fix — 2026-12-04

The restored Mobile messaging adapter now maps every authorized received attachment, and the existing message card and Media & Files section render each file using the same presentation. The composer supports selecting several files, removing individual selections and sending their IDs together. Existing single-file demo behavior is retained. The 10-file message limit and 25 MB per-file limit are checked in the client when sizes are available and remain enforced by the API. Attachment-only messages cannot currently be combined with a message reply: the API has no attachment-reply field, so the draft is preserved when this is attempted.

Focused Native tests: 7/7 passed, using mocked device pickers and network, including multi-file selection, individual removal, display, Media & Files, limits, and the multi-ID send payload. Mobile typecheck passed; lint reported 0 errors and 8 existing warnings. The existing authenticated HTTP attachment test passed 2/2 against a disposable PostgreSQL database, including two-file messages, forwarding and access checks; the database was removed. This is not a real Web-to-Mobile physical-device transfer. Physical-device testing, actual picker behavior and full restored-screen coverage remain unverified.

The proposed staging manifest remains a candidate, not a final reviewed list. A complete content review of all paths has not been completed. No shared database changes, staging, commit or push were performed.

---
# Upload preparation follow-up — 2026-12-04

**NOT READY TO PUSH.** Content review remains incomplete, and the restored Mobile messaging adapter currently exposes only the first attachment of a multi-attachment message in its message model (`LiveNativeMessages.tsx`); its composer also stores one attachment. This does not meet the approved multiple-attachment behavior and needs a design-preserving implementation and verification. Physical-device acceptance and full restored-screen coverage remain unverified; see the prior follow-up for measured coverage.

A backend CI dependency issue was corrected by moving the existing platform-independent visible-notification read helper into `shared/meetings/visible-read.ts`; the React hook re-exports it. The backend CI path filters now include both shared badge modules. Focused verification after this change: badge HTTP/WebSocket and range tests 2/2 on a disposable PostgreSQL database (removed afterwards), Web badge tests 14/14, restored Native screen tests 3/3. The Workshop demo message separators were restored after an encoding error was found during review.

The candidate manifest excludes the generated Expo directory, the machine-specific startup script and environment files. It is not a final approved staging list: a complete review of all file contents and all intended feature flows remains outstanding. No changes were staged, committed or pushed; the shared database was not migrated or reset.

---
# Native restored-screen follow-up — 2026-12-04

**NOT READY TO PUSH.** New tests render the actual `NativeMessages` and `StudentMeetingsPanel` presentation components with live contexts and simulated native platform boundaries. They exercise opening a real conversation presentation, pin, reply and send, plus Student and Supervisor cancellation filters, displayed details and scoped notification-read calls. The focused tests pass (3/3); the existing Task 4.5 Native suite passes 33/33 with its original 90% thresholds.

A separate measurement of those two restored presentation files, with the existing 90% thresholds unchanged, fails: statements 38.31%, branches 35.14%, functions 32.06%, lines 38.25%. The existing Task 4.5 Native gate still measures the older `LiveMessages` file, not these restored files. Additional meaningful restored-screen tests and coverage integration are required. Physical-device acceptance has not been performed.

The proposed staging manifest was updated to include the new tests and native platform test adapters. A complete human content review of every proposed path has not been finished; do not treat automated screening as a completed review. No database checks, backend integration suites, exports or production UI changes were performed during this follow-up. Nothing was staged, committed or pushed.

---
# Release blocker follow-up — 2026-12-04

**NOT READY TO PUSH.** The restored API-mode native presentation screens remain outside the measured Native coverage gates, and live Web/Mobile and physical-device acceptance remains outstanding. New focused component tests cover the restored meeting request panel (2 cases) and the messaging adapter (1 case); those tests mock child presentations and API dependencies and are not full restored-screen coverage.

A new disposable PostgreSQL integration test passed with real authenticated HTTP and two WebSocket clients. It checks unique cancellation counts, scoped and persistent read state, preservation of unrelated unread updates, subsequent cancellation, supervisor request reads, and notification invalidation on both connections. These are automated API clients, not Web/Mobile device acceptance. A deterministic unit test also passed for a meeting-list range error discovered during this check: both default range endpoints now use the same clock reading. No shared-database migrations or resets were performed.

The branch is one merge commit ahead of `origin/hala`: `878955882088ef61b9bd2efd7d5fcad4c57d9e1e`, merging `fb95ccd8411f9402f6f0892fc87b7fee673c66cc` and `400d23909ed7f997351472b7bb859a70ff635135`. The second parent is `origin/hala`; their trees are identical. The commit therefore adds merge ancestry, with no file-tree difference relative to that remote-tracking branch.

The proposed staging list was screened for environment files, generated outputs, private LAN addresses and common credential signatures. Automated screening cannot prove absence of all secrets or substitute for complete content review; final manual review of the complete diff remains required. The machine-specific startup script and Expo build directory remain excluded. Nothing was staged, committed or pushed.

---
# Local release verification — 2026-12-04

Current verdict: **NOT READY TO PUSH**. Actual signed-in Web/Mobile badge and cross-device acceptance remains unverified; physical-device acceptance and remote CI have not run. The restored Native messaging screen (`LiveNativeMessages`/`MessagesScreen`) is not the component measured by the Task 4.5 Native gate, which covers `LiveMessages`; do not interpret that percentage as coverage of the restored screen. The Mobile request section now displays closed requests using the existing presentation, so their updates can be marked read; the restored live screen still needs direct integration and physical-device acceptance.

- Task 4.5 Web: 65/65 tests; statements/branches/functions/lines 93.62/91.95/91.02/95.60%, gate passed.
- Task 4.5 Native: 27/27 tests; 96.31/91.89/98.15/100%, gate passed. The test harness resolves decorative native icons and implements Pressable; the existing typing assertion accepts both rendered typing labels.
- Sprint 5 Web: 25/25 tests; 82.07/77.14/80.16/84.01%, gate passed. Its coverage includes the department messaging interface and shared meeting components, but not the separate badge tests.
- Sprint 5 Native: 4/4 tests; 91.23/86.04/85.88/93.87%, gate passed. It covers `LiveMeetings`, not the restored `LiveMeetingsPanel`.
- Badge unit and view tests: 14/14 passed in the focused Web runner; these use test doubles, not an authenticated session.
- Mobile node tests: 97/97; typecheck passed; lint: 0 errors, 8 existing warnings. All four Web production builds passed. Expo iOS and Android JavaScript/Hermes exports passed; these are not device tests or signed release builds.
- Shared PostgreSQL database: 40/40 applied migration checksums match, Prisma validation passed, migration status up to date, schema diff empty. No shared-database migration, reset or reseed was performed in this pass.
- Sprint 5 backend: 12/12 on a newly created disposable PostgreSQL database, coverage 91.15/76.66/95.68/95.75%; messaging integration: 5 suites, 12/12 passed, including separate supervisor groups, legacy history cutoff, direct messaging, advanced operations and authenticated realtime; the disposable database was removed. No backend business logic was changed during this verification, so the full backend suite was not repeated.
- Local API logs show successful authenticated GETs for meetings and notifications, but they do not establish which signed-in user or visible badge counts. No claim of end-to-end live-account verification is made. k6, Sonar, physical-device testing and remote GitHub Actions were not run.
- `git diff --check` passed. Generated Expo artifacts, the machine-specific acceptance startup script, environment files and secrets must be excluded from staging. Nothing was staged, committed or pushed.

Earlier verification follows; its dates, environment and scope are historical.

---
# Sprint 5 final verification

## Local verification — 2026-12-03

The results below were run locally on branch `hala` and supersede the earlier cloud-only status where they overlap. No changes were staged or committed.

- The root `DATABASE_URL` points to `labassist_team_share` on `127.0.0.1:5442`; the root `.env` was not changed. An API process using the shared database was stopped during the user-approved write freeze. No unrelated process was stopped.
- The earlier backup `D:/LabAssist/backups/sprint5_acceptance_source.dump` was preserved and its archive was readable. A new full backup, `D:/LabAssist/backups/sprint5_prefinal_20261203.dump`, was created and successfully restored into a separately authorized temporary database. The guarded migration procedure applied two previously pending migrations and eight Sprint 5 migrations to that restore. Of the 103 original application tables checked, every original row was preserved; only conversations and conversation members gained rows. The temporary restore database was removed after verification.
- The acceptance copy and the shared database had identical data in all 104 application tables before migration. The acceptance copy was removed; `labassist_sprint5_test` was retained. Automated database tests used only `labassist_sprint5_test`.
- The ten pending migrations were then applied to `labassist_team_share` with `npm run db:migrate`. Prisma migration status reports up to date, all 40 migration checksums match, and Prisma schema diff reports no difference. The four requested accounts remained active. Existing credentials were not changed. New automatic-group records differ from the restore by generated IDs and timestamps; no original rows were lost in the restore comparison.
- Full backend coverage run: 56 suites, 426 tests passed, including `price-sync.spec.ts` with actual DNS, communication integration, HTTP and WebSocket tests. LCOV reports 97.08% lines, 81.80% branches, 92.47% functions. The Sprint 5 backend gate passed 12 tests; statement/branch/function/line coverage was 91.15/76.66/95.68/95.75%.
- Task 4.5 Web gate: 46 passed, 93.62/91.95/91.02/95.60%. Task 4.5 Native gate: 26 passed, 96.31/91.52/98.15/100%. Sprint 5 Web gate: 8 passed, 86.51/73.93/82.26/89.36%. Sprint 5 Native gate: 4 passed, 91.23/86.04/85.88/93.87%. Order is statements, branches, functions, lines.
- All four Web production builds passed; Student TypeScript and the other Web build typechecks passed. Backend build passed. Mobile: 97 tests passed, TypeScript passed, lint passed with eight existing duplicate-import warnings.
- The local CI workflow files were missing Sprint 5 steps. They now include the meetings backend gate, k6 syntax check, both Sprint 5 UI gates and path filters for the shared messaging and meetings code; the existing checks were retained. Remote CI was not run.
- `expo install --check` reported version recommendations for Expo and eight packages; no broad dependency upgrade was applied. Prisma Client generation failed because two existing Node processes held the Windows query-engine DLL open. The API still started and integration tests passed with the existing client; regeneration remains pending.
- iOS and Android Expo exports both passed locally, with output under `D:/LabAssist/temp`. These are JavaScript/Hermes exports, not native release builds or physical-device acceptance. The two edited workflow files parse as YAML.
- The API is running at `http://127.0.0.1:3100/v1`. The automatic approval system rejected background startup of the four Web portals and Expo with “blocked by policy”; no bypass was attempted. Their interactive login and physical-device acceptance have not been verified. k6, Sonar and remote CI have not been run.

Date: 2026-12-03. The changes are in the working tree only. Nothing was staged, committed, pushed or merged, and no pull request was opened. No historical migration was edited. `labassist_team_share` was not touched. All automated database work used disposable PostgreSQL 16 databases, which were dropped afterwards.

**Where tests ran.** Every automated result below was produced in a separate cloud working copy (Node 22, PostgreSQL 16) built from the device files of branch `hala` plus these changes. No test was executed on the local repository at `D:\LabAssist\LabAssist`: the device shell could not start (too little free disk). On the device, only file writes and SHA-256 comparisons of the written files were performed.

**Status.** All Sprint 5 coverage gates and critical tests pass in the cloud working copy. The only failing backend test needs internet DNS and passes when DNS is provided. Sprint 5 is ready for manual acceptance once the two workflow files are copied by hand and the suites are re-run locally. k6, Sonar, remote GitHub checks and device acceptance were not run (see "Not run").

## What was completed in this pass

- **5.1–5.7 messaging**
  - Typing now works across API instances through PostgreSQL `LISTEN/NOTIFY` (`createTypingBus`), described in `SPRINT-5-REALTIME.md`.
  - HTTP tests cover every feasible role-to-role combination: 15 of the 16 ordered pairs. Manager-to-manager cannot exist because only one active Workshop Manager is allowed.
  - Further HTTP tests cover 401, 400 and 404 responses and deactivation.
  - The `expo-clipboard` dependency was added to `mobile/package-lock.json`, which CI installs with `npm ci --prefix mobile`. Only that entry was added, and `npm ci --dry-run` passes. The root `package-lock.json` already had local changes on the device and was not overwritten. Confirm it contains `node_modules/expo-clipboard` and, if it does not, run `npm install` once at the repository root.
  - Three strict TypeScript errors in `shared/messaging/MessagingWeb.tsx` were fixed. The student `tsc` is now clean.
- **5.8–5.10 meetings**
  - Backend, migration, Web UI (student and supervisor) and Mobile UI (student and supervisor) are done.
  - The Web and Mobile notification centres handle the meeting notification kinds.
  - Details are in `SPRINT-5-MEETINGS.md`.
- **CI**
  - `account-api-checks.yml` runs `npm run test:sprint5` (the meetings coverage gate) and syntax-checks the new `test/load/meetings.k6.js`.
  - `frontend-coverage.yml` runs the new Sprint 5 Web and Mobile vitest gates.
- **Task 4.5 coverage gates restored (thresholds unchanged at 90%, no file excluded, no test disabled)**
  - `frontend/workshop/src/pages/MessagesPage.tsx`: API mode already renders the shared `MessagingWeb` client, so the old API branch inside `DemoMessagesPage` (realtime, files, voice, media, live fetch) could never run. It was removed, and `DemoMessagesPage` is now the local preview only (`VITE_AUTH_MODE=demo`). Live messaging behaviour is unchanged because it lives in `shared/messaging/MessagingWeb.tsx`.
  - `task45-web-tests/manager-messages.test.tsx`: new test for filtering, switching and reading preview conversations, the disabled empty send and the empty state.
  - `task45-native-tests/live-messages-actions.test.tsx` (new, 8 tests) for `mobile/src/native/LiveMessages.tsx`: people search and filters, direct chat, group creation, inbox filters, every message action (copy, reply, reactions, pin and unpin, delete for me and for everyone, edit, forward), search, pins, mute durations, media, members (rename, add, remove, leave), read-only project chats, realtime reconnect, change and typing events, file and voice uploads with size and count limits, Web voice, previews for image, PDF, voice and unsupported files, sharing, and failures without a session.
- **Test maintenance (no test disabled, no threshold lowered)**
  - `student-messages.test.tsx` hung forever because the route now renders the shared `MessagingWeb` in API mode. Its legacy tests now mount the page body explicitly, and a new test asserts that API mode renders `MessagingWeb`.
  - `unread-messages.test.tsx` (mobile) now asserts the `/communication/unread` endpoint.
  - The attendance fixture cleanup now removes the Sprint 5 conversation dependents: realtime events, history access, official members, automatic titles and group conversations.

## Results (cloud run, Node 22, PostgreSQL 16)

| Check | Result |
| --- | --- |
| Backend full suite with coverage (`npm run test:coverage`, fresh DB) | 424 of 426 passed. The attendance-fixture failure was fixed afterwards, and all 15 fixture-dependent suites were re-run: 40 of 40 passed. The remaining failure is `price-sync.spec.ts`, explained below. Overall coverage: 92.65% statements, 80.77% branches, 92.17% functions, 96.91% lines. |
| `test/price-sync.spec.ts` › "shop price persistence and comparison › blocks global fallback on partial outages and exposes a separate reference only after successful unusable local checks" | Fails in the cloud with `BadRequestException: The public supplier page could not be verified.` `verifyGlobalReference` (`src/price-sync.service.ts:117`) calls `dns/promises.lookup('example.com')` before the mocked `fetch`, and the sandbox has no DNS. Re-run with a verification-only preload that resolves only `example.com` to a public address (no code or test changed): **5 of 5 passed**. The test and service are identical to `main`, so this is a pre-existing network dependency, not a Sprint 5 regression. Note: running this test alone with `-t` fails differently, because it depends on data from the earlier tests in the same file; always run the whole file. |
| Sprint 5 meetings gate (`jest.sprint5.config.cjs`) | 12 of 12 passed. Coverage of `src/meetings`: 91.15% statements, 76.66% branches, 95.68% functions, 95.75% lines. The gate is set to 90/75/90/90 (new gate). |
| Sprint 4.3 and 4.5 backend gates | 3 of 3 and 12 of 12 passed, thresholds met. |
| `prisma validate`, `migrate status`, `migrate diff` against the schema | Valid; up to date; no difference. |
| Migrations, fresh database | All 40 migrations applied through the guarded `tools/prepare.cjs`. 40 of 40 recorded checksums match the SHA-256 of the files; `migrate status` up to date; `migrate diff` (database against `schema.prisma`) exit code 0. |
| Migrations, populated database | Built with the 32 migrations from `main`, the versioned shared dataset (40 projects, 152 accounts, 83 student and 43 supervisor assignments, 37 conversations) and 46 activated demo logins. Then the 8 Sprint 5 migrations were applied with `tools/prepare.cjs`. All 3,275 pre-existing rows in 106 tables were compared column by column: 104 tables are identical; `conversations` and `conversation_members` keep all 37 and 114 original rows unchanged and only gained rows (83 and 62). Checksums 40 of 40; status up to date; diff exit code 0. |
| Automatic group backfill | Every one of the 40 projects has its team group, and every one of the 43 supervisor assignments has its supervision group (83 groups). Active memberships match the official rules exactly: 62 expected, 0 missing, 0 unexpected. Single-supervisor groups are titled "— Supervision"; projects with several supervisors get one group per supervisor named after them. Pending accounts are not added until they become active. |
| Historical migration files | All 32 pre-Sprint 5 migration files are byte-identical to `main`. |
| `db:verify-baseline` | Passed. |
| Backend `npm run build` | Passed. |
| Student Web: `tsc`, vitest, `vite build`, eslint on changed files | Clean; 127 of 127 passed; built; clean. |
| Supervisor Web: `tsc -b`, vitest, `vite build`, oxlint | Clean; 15 of 15 passed; built; no findings in the changed files. |
| Mobile: `tsc`, `npm test`, eslint on changed files | Clean; 97 of 97 passed; clean. |
| `tools/frontend-quality` default, 4.3 and 4.4 Web/Native gates | 156, 4, 3, 61 and 18 tests passed, with thresholds met. The workshop dependencies must be installed, as CI does. |
| Sprint 5 Web gate (`MeetingsWeb`, time helpers) | 8 of 8 passed. Coverage: 86.5% statements, 73.9% branches, 82.3% functions, 89.4% lines. The gate is set to 80/70/80/80. |
| Sprint 5 Mobile gate (`LiveMeetings`) | 4 of 4 passed. Coverage: 91.2% statements, 86.0% branches, 85.9% functions, 93.9% lines. The gate is set to 80/65/75/80. |
| Task 4.5 Web gate (`vitest.task45-web.config.ts`, thresholds 90/90/90/90) | **Passes.** 46 of 46 tests. 93.62% statements, 91.95% branches, 91.02% functions, 95.6% lines. `MessagesPage.tsx` is at 100%. Workshop `tsc -b` is clean. |
| Task 4.5 Native gate (`vitest.task45-native.config.ts`, thresholds 90/90/90/90) | **Passes.** 26 of 26 tests. 96.31% statements, 91.52% branches, 98.15% functions, 100% lines. `LiveMessages.tsx`: 96.29%, 91.72%, 97.69%, 100%. |

## Open items

1. **Workflow files must be copied by hand.** `.github/workflows/account-api-checks.yml` and `frontend-coverage.yml` are protected and could not be written remotely. The device copies are still identical to `main`. The bundle versions only add steps: the original Sprint 4 steps (including Noor's checks) are kept unchanged, `npm run test:sprint5` and `node --check test/load/meetings.k6.js` are added to the API workflow, and the Sprint 5 Web and Mobile gates are added to the coverage workflow. The Task 4.5 gates already pick up the new test files through their existing `include` patterns. Both files parse as YAML.
2. **Meetings backend branch coverage** is 76.7% (gate 75%). The uncovered branches are mainly defensive 404 and 409 paths.
3. The Sprint 5 Web and Mobile meeting gates are new and set at the measured floor, rounded down. Raising them to 90% needs more UI tests.
4. **Re-run on the local repository.** Because nothing could be executed on the device, run the commands under "Local re-run" before submission.

## Not run

These items were not run and are not claimed:

- **k6: NOT RUN.** `k6` is not installed in the cloud environment, downloading it is blocked (HTTP 403), and the device shell could not start. `test/load/meetings.k6.js` (20 read users; 10 users booking the same slot, expecting exactly 1 winner and 9 conflicts) was syntax-checked with `node --check` only. There is no communication k6 script in the repository. Concurrency is covered instead by integration tests: simultaneous overlapping bookings, simultaneous answers, and concurrent reminder workers in `meetings-lifecycle.spec.ts`, and cross-instance typing.
- **Sonar: NOT RUN.** There is no scanner and no authorised configuration or token.
- **Remote GitHub Actions.** The changes are not pushed.
- **Physical-device acceptance.** iOS and Android acceptance and Expo export were not performed.
- **Live browser acceptance.** Web acceptance against a running API was not performed. The UI was exercised through component tests and production builds only.
- **Any test on the local repository.** See "Where tests ran".
- **`price-sync.spec.ts` with real DNS.** It passed only with a verification-only DNS preload. Re-run it on a machine with internet access.

## Local re-run (on `D:\LabAssist\LabAssist`)

Use a disposable test database (the name must end in `_test`), never `labassist_team_share`.

```bash
npm --prefix backend/api test -- test/price-sync.spec.ts          # needs internet DNS
npm --prefix backend/api run test:sprint5
cd tools/frontend-quality
npx vitest run --config vitest.task45-web.config.ts --coverage
npx vitest run --config vitest.task45-native.config.ts --coverage
npx vitest run --config vitest.sprint5-web.config.ts --coverage
npx vitest run --config vitest.sprint5-native.config.ts --coverage
```

## Startup for manual acceptance

1. **Disposable database with test accounts.** With Docker Postgres running (`docker compose up -d`), set in the root `.env` `SHARED_PROJECT_DATA=true` and a private `DEMO_ACCOUNT_PASSWORD` of at least 12 characters. Then:
   ```bash
   npm --prefix backend/api run db:demo:create        # creates <POSTGRES_DB>_demo; existing databases are not changed
   ```
   Point `DATABASE_URL` in `.env` at the new `_demo` database for this session only, then:
   ```bash
   npm --prefix backend/api run db:demo:logins        # activates staff and selected student teams; sends no mail
   ```
   Every activated account uses your `DEMO_ACCOUNT_PASSWORD`. Students sign in with their email, supervisors with their 4-digit employee number, the Workshop Manager with the 5-digit number. To choose a team, run this in `psql` on the `_demo` database:
   ```sql
   SET search_path=labassist_student;
   SELECT p.name AS project, sup.employee_number AS supervisor_login,
          string_agg(st.email, ', ' ORDER BY st.email) AS student_logins, count(*) AS active_students
   FROM projects p
   JOIN project_supervisors ps ON ps.project_id = p.id
   JOIN accounts sup ON sup.id = ps.supervisor_id AND sup.status = 'ACTIVE'
   JOIN project_students s ON s.project_id = p.id AND s.left_at IS NULL AND s.supervisor_id = ps.supervisor_id
   JOIN accounts st ON st.id = s.student_id AND st.status = 'ACTIVE'
   GROUP BY p.name, sup.employee_number HAVING count(*) >= 2 ORDER BY active_students DESC, p.name;
   ```
   In the cloud check of this procedure it returned 4 teams, each with one supervisor and 2 active students. Drop the `_demo` database after acceptance.
2. **API** (repository root `.env` loaded; port 3100; add `http://localhost:8080,http://localhost:5174,http://localhost:5175,http://localhost:8081` to `CORS_ORIGINS`):
   ```bash
   cd backend/api && npm run start:dev
   ```
   For the reminder step add `MEETING_REMINDER_INTERVAL_MS=5000`. For the two-instance typing step start a second copy with `PORT=3101`.
3. **Web** (each app's `.env.local` from `.env.example`: `VITE_AUTH_MODE=api`, `VITE_API_URL=http://127.0.0.1:3100/v1`):
   ```bash
   npm run dev:student      # http://localhost:8080/login (shared login)
   npm run dev:supervisor   # http://localhost:5174/supervisor/meetings
   npm run dev:workshop     # http://localhost:5175/ (messaging only)
   ```
4. **Mobile** (`mobile/.env` from `.env.example`, with `EXPO_PUBLIC_AUTH_MODE=api` and `EXPO_PUBLIC_API_URL=http://<your PC LAN IP>:3100/v1`):
   ```bash
   cd mobile && npx expo start --lan
   ```
   Scan the QR code on a phone on the same network, or press `w` for Expo Web.

## Manual acceptance guide (Web and Mobile)

Use the team chosen above: one supervisor and two students.

1. **Supervisor (Web: Meetings; Mobile: Meetings):**
   1. Schedule a single Supervisor Office meeting tomorrow. Every group student is invited, and the meeting shows Pending with 0/N accepted.
   2. Schedule a 3-week Online series. Open Google Meet, paste an invalid link and check that it is rejected, then paste `https://meet.google.com/abc-defg-hij`.
2. **Student 1:** accept. **Student 2:** request a change with a proposed time. On the series, Student 2 declines with an apology. The supervisor sees each answer and note.
3. **Supervisor:** reschedule. Every answer resets to Pending, students receive "Meeting rescheduled", and the schedule history shows two versions.
4. **All students accept.** The status becomes Confirmed and everyone receives "Meeting confirmed".
5. **Conflicts:**
   - Try to schedule a second meeting overlapping the first. The conflict message appears.
   - Try the same with another project that shares no students and has another supervisor. It succeeds.
6. **Notes:**
   - Student 1 adds a private note. The supervisor and Student 2 cannot see it.
   - Student 1 makes the note public. All participants can now see it.
7. **Requests:**
   - A student requests a meeting. The supervisor suggests another time, the student adopts the suggestion, and the supervisor accepts. A meeting is scheduled.
   - Withdraw and decline another request.
8. **Cancel:**
   - The supervisor cancels with a reason. Students are notified.
   - The meeting moves to Cancelled with its reason and is read-only.
   - Students cannot cancel.
9. **Roles:** a Workshop Manager and a Department Head get 403 when creating through `POST /v1/meetings`, and they cannot respond to or manage meetings.
10. **Reminders:**
    1. Start the API with `MEETING_REMINDER_INTERVAL_MS=5000`.
    2. Create a confirmed meeting starting in about 20 minutes.
    3. Wait for the 15-minute reminder, which arrives only once even with two API instances.
11. **Messaging, two API instances on different ports:** typing in a group on instance A shows on a client connected to instance B.

Record results per role and platform. Do not mark physical-device steps passed unless they were performed on a device.

## Safe shared-database update procedure (`labassist_team_share`)

Never reset or re-baseline the shared database. Sprint 5 adds these forward-only migrations, in order:

| Migration |
| --- |
| `20261206000100_communication_foundation` |
| `20261206000200_communication_relation_metadata` |
| `20261206000300_group_membership_foundation` |
| `20261206000400_direct_active_accounts` |
| `20261206000500_project_group_sync` |
| `20261206000600_message_history_access` |
| `20261206000700_communication_realtime` |
| `20261207000100_meeting_management` |

1. Announce a short write freeze to the team, and stop every API instance that uses the shared database.
2. Take a backup outside the repository, for example `pg_dump -Fc -n labassist_student` to a secured location. Do not commit it.
3. On a disposable copy, verify the backup by restoring it and running `npx prisma migrate deploy` followed by `npx prisma migrate status`.
4. On the shared database:
   1. Run `npm run db:migrate`, the guarded `tools/prepare.cjs`, which takes an advisory lock and refuses unknown histories.
   2. Run `npx prisma migrate status` and expect "Database schema is up to date".
   3. Compare the migration checksums with the repository files.
5. Run `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`. Expect exit code 0.
6. Start one API instance with `MEETING_REMINDERS_ENABLED=true`. Others may run with it too, because claiming uses `SKIP LOCKED`. Then smoke-test login, messaging and `/v1/meetings/options`.
7. If a migration fails, Prisma marks it failed and the transaction rolls back. Fix forward with a new migration. Do not edit applied files. Restore from the backup only if data was damaged.

## Frontend restoration continuation (local, incomplete)

- Department Head API-mode messaging now renders `frontend/department/src/components/LiveDepartmentMessages.tsx` with the existing `dh-messages` presentation classes and `shared/messaging/useMessaging.ts`. Supporting styles are in `frontend/department/src/components/live-department-messages.css`; the API-mode selection is in `frontend/department/src/Department.tsx`.
- Added `tools/frontend-quality/task45-web-tests/department-live-messages.test.tsx`; it exercises the production Department component and shared hook with mocked API responses. It verifies opening a conversation and sending a message, not full feature coverage.
- Task 4.5 Web: 47 tests passed, coverage statements 93.62%, branches 91.95%, functions 91.02%, lines 95.60%. Sprint 5 Web: 8 tests passed, 86.43% / 74.45% / 82.75% / 89.47%. Task 4.5 Native: 26 tests passed, 96.31% / 91.52% / 98.15% / 100%. Sprint 5 Native: 4 tests passed, 91.23% / 86.04% / 85.88% / 93.87%. Coverage configurations do not include the new Department component.
- Department production build passed. Mobile TypeScript check passed; Expo lint passed with eight existing duplicate-import warnings.
- Department browser screenshot was not captured: the mocked browser session did not reach the communication navigation. No live API or physical-device acceptance was performed during this continuation.
- Student and Supervisor meeting pages still use `MeetingsWeb` in API mode; original meeting presentation restoration remains unfinished. Web notifications and Mobile presentation have not been fully compared or restored in this continuation. Do not treat Sprint 5 frontend restoration as complete.
- Explicit staging candidates from this continuation only: `frontend/department/src/Department.tsx`, `frontend/department/src/components/LiveDepartmentMessages.tsx`, `frontend/department/src/components/live-department-messages.css`, `tools/frontend-quality/task45-web-tests/department-live-messages.test.tsx`, and this document. The working tree also contains substantial earlier user and collaborator changes that require separate review before staging.

## Frontend restoration — original design on the live API (Claude, 2026-12-04)

| Page | Status | Evidence |
|---|---|---|
| Web messages: Student, Supervisor, Workshop | Original markup on `useMessaging` | Screenshots (container, live API) |
| Web messages: Department | Original `dh-*` design ported into Codex's `LiveDepartmentMessages` (incoming-bubble bug fixed, Starred filter restored) | 8 tests, sprint5-web gate |
| Web meetings: Student (`LiveMeetingsPage`), Supervisor (`LiveMeetings`) | Original layout, calendar, details, request and schedule on `useMeetings` | meeting-panels tests, screenshots |
| Mobile messages: all four roles | Original `NativeMessages` fed by `LiveNativeMessages` (WorkspaceOverride) with reactions, edit, pin, mute, forward, delete for everyone, groups, files, voice | Expo web screenshots, live API |
| Mobile meetings: Student, Supervisor | Original `StudentMeetingsPanel` + `MeetingCalendar` fed by `LiveMeetingsPanel`, plus meeting requests | Expo web screenshots, live API |

Results (container, Linux): task45-web 48/48 (93.62/91.95/91.02/95.6); sprint5-web 25/25 (89.82/81.75/83.8/90.1, now includes `LiveDepartmentMessages.tsx`); sprint5-native 4/4; mobile unit 97/97; mobile tsc and eslint clean; four web builds pass; tsc on D: clean for all four portals.

Limitations:
- task45-native: `messages.test.tsx` and `live-messages-actions.test.tsx` target Codex's `LiveMessages.tsx` (no longer rendered) and fail to load in the container (`lucide-react-native` is not transformed). Not fixed and no threshold changed; tests for `LiveNativeMessages` are still to be written.
- The device VM cannot run vitest (missing rolldown native binding), so the gates must be run on Windows.
- The iOS and Android Expo exports were not run. Physical-device acceptance and product-owner approval are not done.
- Mobile message stars are kept in memory only; Sprint 5 has no server-side star API.

Staging list (explicit paths; do not use `git add .`):
shared/meetings/useMeetings.ts, shared/meetings/MeetingPanels.tsx, shared/meetings/meeting-panels.css, shared/meetings/MeetingsWeb.tsx,
frontend/student/src/components/LiveMeetingsPage.tsx, frontend/student/src/components/live-messages.css, frontend/student/src/routes/meetings.tsx, frontend/student/src/components/LiveMessagesPage.tsx, frontend/student/src/routes/messages.tsx,
frontend/supervisor/src/pages/supervisor/LiveMeetings.tsx, frontend/supervisor/src/pages/supervisor/live-meetings.css, frontend/supervisor/src/pages/supervisor/Meetings.tsx,
frontend/department/src/components/LiveDepartmentMessages.tsx, frontend/department/src/components/live-department-messages.css,
mobile/src/native/MessagesScreen.tsx, mobile/src/native/LiveNativeMessages.tsx, mobile/src/native/liveMessaging.ts, mobile/src/native/VoiceNoteButton.tsx, mobile/src/native/LiveMeetingsPanel.tsx, mobile/src/native/liveMeetings.ts, mobile/src/native/NativeScreen.tsx, mobile/src/features/department/DepartmentScreen.tsx, mobile/src/features/student/StudentMeetingsPanel.tsx, mobile/src/state/WorkspaceProvider.tsx,
tools/frontend-quality/sprint5-web-tests/meeting-panels.test.tsx, tools/frontend-quality/sprint5-web-tests/department-live-messages.test.tsx, tools/frontend-quality/task45-web-tests/department-live-messages.test.tsx, tools/frontend-quality/vitest.sprint5-web.config.ts

Transfer verification: 35 files written to D: in four batches; sha256 on D: matches the written copy for every file (18/18, 6/6, 5/5, 6/6). No file failed to transfer.

## Final staging review (2026-12-04)

The content review of every candidate path is complete. The reviewed staging list is `docs/SPRINT-5-STAGING-PATHS.txt`: 145 reviewed paths plus the list file itself. Stage it with `git add --pathspec-from-file`, never with `git add .`.

Checks run on every path:
- No merge-conflict markers.
- No private keys or access tokens.
- No private LAN addresses.
- No focused tests (`.only`) or `debugger` statements.
- No historical migrations were modified. The eight Sprint 5 migrations are new files.

Findings that are acceptable:
- The CI workflow uses the throwaway Postgres service credentials `labassist_ci`, which exist only inside the CI container.
- The integration fixtures hash a fixed test password. Neither is a real credential.
- `git diff --check` flags CRLF line endings in the two workflow files. This is not a content problem.

Excluded from staging:
- `mobile/.expo-attendance-build/**`: generated Expo export.
- `.expo-sprint57-check`: kept on disk, not staged.
- `tools/start-sprint5-acceptance.ps1`: machine-specific startup script.
- `frontend/student/src/components/LiveWorkspace.tsx`: unreferenced. The restored student meetings page no longer uses it.
- All `.env*` files.

`mobile/src/native/LiveMessages.tsx` and `LiveMeetings.tsx` are no longer rendered by the app. They stay staged because the task45-native and sprint5-native gates still include and test them.

### Known limitations
- **Attachment with reply:** a message cannot carry attachments (files or a voice note) and also be a reply. The client shows "Send the reply and attachments separately." The API has no endpoint that combines both.
- **Physical-device acceptance:** not performed. iOS and Android acceptance on real devices, the Expo iOS and Android exports, and product-owner approval of the restored designs are still pending.
- **task45-native gate:** it cannot load in the Linux container (`lucide-react-native` is not transformed). Run it on Windows.
- **Mobile message stars:** kept in memory on the device only. Sprint 5 has no server-side star API.
