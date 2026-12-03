# Sprint 4.5 — Equipment and Returns

The manager issues the fixed three-item kit and records individual returns. Students see their group's equipment and progress. Outstanding obligations remain available for historical groups. Managers can choose an eligible student and review an editable reminder in Messages before sending it; students can reply. Conversation and notification read state is persistent.

## Verification status

Final acceptance is **not complete**. On 2026-12-03, a fresh disposable PostgreSQL 17 database passed the repository test bootstrap and all 30 migrations, including the four equipment migrations. Prisma validation and the CI `db pull --print` schema comparison passed. The equipment and reminder PostgreSQL integration suites passed 4 tests; the attendance, supervision, table and announcement PostgreSQL regression suites passed 13 tests. These include concurrent partial returns, notification and recipient checks, historical reminder eligibility, and an authenticated HTTP message round trip.

Scoped measured coverage (statements / branches / functions / lines): backend 100 / 100 / 100 / 100%; Web 93.65 / 90.66 / 90.96 / 95.75%; Mobile 96.59 / 90.90 / 98.03 / 100%. All three scoped 90% gates passed independently. The backend suite passed 12 tests, including PostgreSQL integration; the Web and Mobile interaction suites passed 32 and 13 tests respectively with mocked APIs. The Web scope includes the existing Student and Workshop Messages pages as well as equipment pages. These tests do not replace browser acceptance against the real backend.

Student and Workshop Web builds and Mobile typecheck, lint and Expo Web and iOS exports passed locally. Full Student Web lint on this Windows checkout failed with widespread CRLF/Prettier errors. Real-backend browser acceptance, physical iPhone acceptance and visual comparison of the application layouts remain outstanding. Do not treat the feature as release-ready until they pass.

The three shared SVG equipment illustrations were rendered and visually inspected on 2026-12-03; they depict the multimeter, glue gun and wire cutter. This isolated asset review did not inspect the application layouts. A separate browser-test database and accounts were created, but automatic tool policy review rejected the command to start its backend, so browser acceptance could not be performed.

An initial clean Linux Node 22 workflow run passed the full 299-test backend suite and all backend coverage gates. The frontend workflow passed the account, Sprint 1 and Sprint 2 coverage stages and role baselines, then failed the Task 4.4 Web branch gate at 85.22%. Focused notification read-state and preview tests were added; the Task 4.4 Web gate then passed at 96.34% statements, 91.50% branches, 92.74% functions and 98.47% lines. A second clean run passed the backend sequence but one of the 146 Sprint 1 frontend tests failed during a slow run, after the same suite had passed previously. A subsequent clean Node 22 frontend run reached the end of the full CI coverage command sequence with all gates passing, including Task 4.4, 4.3 and 4.5. Its PowerShell wrapper reported exit 1 because it converted an npm notice on stderr into a NativeCommandError; the Linux script's completion marker was reached after all commands under `set -e`. Artifact upload is GitHub-specific and was not executed locally. Docker Compose configuration validation passed separately.

## Manual startup (Git Bash)

Use an explicitly approved **disposable** PostgreSQL database with the migrations and test accounts already provisioned. Never use production data for handover or return tests. Supply its connection string securely in your shell; do not commit it. In separate Git Bash terminals from `D:/LabAssist/LabAssist`:

```bash
cd /d/LabAssist/LabAssist/backend/api
read -rs -p 'Disposable DATABASE_URL: ' DATABASE_URL; echo
export DATABASE_URL PORT=3100
npm run start:dev
```

```bash
cd /d/LabAssist/LabAssist/frontend/workshop
VITE_AUTH_MODE=api VITE_API_URL=http://127.0.0.1:3100/v1 npm run dev -- --host 0.0.0.0 --port 5175
```

```bash
cd /d/LabAssist/LabAssist/frontend/student
VITE_AUTH_MODE=api VITE_API_URL=http://127.0.0.1:3100/v1 npm run dev -- --host 0.0.0.0 --port 8080
```

```bash
cd /d/LabAssist/LabAssist/mobile
read -r -p 'Computer LAN IPv4 address: ' LABASSIST_HOST
EXPO_PUBLIC_AUTH_MODE=api EXPO_PUBLIC_API_URL="http://${LABASSIST_HOST}:3100/v1" EXPO_PUBLIC_LABASSIST_API_URL="http://${LABASSIST_HOST}:3100/v1" npx expo start --lan
```

Open `http://127.0.0.1:5175` and `http://127.0.0.1:8080`; for iPhone scan the Expo QR code on the same network. Configure backend CORS and its existing required secret environment variables for the disposable environment, without copying secrets into this document. Use manager and student credentials created for that disposable database.

## Manual acceptance

1. Sign in as manager and open Equipment & Returns. Check the three illustrations, issue a kit to a test group and verify Not Issued changes to Issued.
2. Return one item; verify Partially Returned and matching remaining items. Verify the student's read-only equipment view and notification, then return the remainder and check Fully Returned.
3. For a group with outstanding equipment, choose a student, open Send Reminder, verify only outstanding items are listed, edit and send the draft.
4. Sign in as that student on Web and Mobile; open the message, reply, and confirm the manager receives it. Check unread indicators and that reading on one client updates the other after refresh.
5. Repeat reminder eligibility with a historical test group whose table has been released, and check another group's student cannot access the conversation. Inspect Web and iPhone layouts, equipment illustrations and localization.
