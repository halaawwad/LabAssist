# Workshop announcements: local acceptance

The manager sends an immutable announcement to active-term groups with active table allocations. Student recipients have current group memberships; supervisor recipients are the individually assigned supervisors of those students. A specific-group announcement includes only its students. Delivery uses the persistent in-app inbox across Web and Mobile; remote push notifications are outside the scope of this task. Retrying the same request ID with the same content returns the original result; using it with different content is rejected.

## Database and backend

Use an isolated PostgreSQL database with the existing project bootstrap procedure. Check migration status before applying `20261204000100_workshop_announcement_metadata` and `20261204000300_announcement_idempotency`. Do not point destructive test commands at a shared or production database. Configure `DATABASE_URL` for the isolated database and start the API normally.

To create disposable acceptance accounts and an allocated group, set `TASK43_DATABASE_URL` to an isolated URL whose database name ends in `_test`, then run:

```bash
cd /d/LabAssist/LabAssist/backend/api
export TEST_DATABASE_URL="$TASK43_DATABASE_URL"
export MAIL_ENCRYPTION_KEY="$TASK43_TEST_MAIL_KEY"
npm test -- --runTestsByPath test/integration/workshop-announcements.spec.ts
```

This test creates a manager, student, and individually assigned supervisor with the **test-only** password defined in that test file. To identify the latest fixture, set `TASK43_PSQL_URL` to the same database connection without Prisma's `?schema=...` parameter and run:

```bash
psql "$TASK43_PSQL_URL" -Atc "SELECT m.employee_number,stu.email,sup.employee_number FROM labassist_student.workshop_records r JOIN labassist_student.accounts m ON m.id=r.created_by JOIN labassist_student.workshop_record_recipients rr ON rr.record_id=r.id JOIN labassist_student.accounts stu ON stu.id=rr.account_id JOIN labassist_student.project_students ps ON ps.student_id=stu.id AND ps.left_at IS NULL JOIN labassist_student.accounts sup ON sup.id=ps.supervisor_id WHERE r.title='Supervisor notice' AND stu.role='STUDENT' AND length(stu.password_hash)>90 AND length(sup.password_hash)>90 ORDER BY r.created_at DESC LIMIT 1"
```

The output is manager employee number, student email, and supervisor employee number, separated by `|`. These accounts belong only to the isolated test database.

In Git Bash, after setting `TASK43_DATABASE_URL` to the isolated database URL and `TASK43_TEST_MAIL_KEY` to a 64-character hexadecimal test key, run:

```bash
cd /d/LabAssist/LabAssist/backend/api
export DATABASE_URL="$TASK43_DATABASE_URL"
export MAIL_ENCRYPTION_KEY="$TASK43_TEST_MAIL_KEY"
export PUBLIC_APP_URL="http://localhost:8081/native"
export CORS_ORIGINS="http://localhost:8080,http://localhost:5174,http://localhost:5175,http://localhost:8081"
export PORT=3194
npm run build
npm start
```

Use separate Git Bash terminals for the Web portals:

```bash
cd /d/LabAssist/LabAssist/frontend/workshop
VITE_AUTH_MODE=api VITE_API_URL=http://127.0.0.1:3194/v1 npm run dev -- --host 127.0.0.1 --port 5175
```

```bash
cd /d/LabAssist/LabAssist/frontend/student
VITE_AUTH_MODE=api VITE_API_URL=http://127.0.0.1:3194/v1 npm run dev -- --host 127.0.0.1 --port 8080
```

```bash
cd /d/LabAssist/LabAssist/frontend/supervisor
VITE_AUTH_MODE=api VITE_API_URL=http://127.0.0.1:3194/v1 npm run dev -- --host 127.0.0.1 --port 5174
```

Open `http://localhost:5175`, `http://localhost:8080`, and `http://localhost:5174`, respectively. Use accounts from the isolated fixture.

## Web

1. Sign in as a Workshop Manager using an account from the isolated fixture. Confirm at least two active-term groups are allocated to tables; assign one supervisor to students in both groups and leave another group without a table.
2. On the dashboard choose **Send announcement**. Enter a title and message, choose the term, audience, and priority, then confirm. Repeat for all three audiences and priorities.
3. Sign in as an allocated student and the assigned supervisor. Open notifications and verify the title, message, time, and red/orange/green priority marker. Read an announcement, reopen the inbox and verify it remains read.
4. Confirm the unallocated group and a supervisor with no individual student assignment do not receive the message. Release a group's table and confirm it receives no later broadcasts. A specific-group message must not reach supervisors.

## Physical iPhone

Install Expo Go on the phone, connect it to the same network as the computer, and start the isolated backend as above. Use the computer's LAN address:

```bash
cd /d/LabAssist/LabAssist/mobile
export EXPO_PUBLIC_AUTH_MODE=api
export EXPO_PUBLIC_API_URL="http://YOUR_COMPUTER_LAN_IP:3194/v1"
npx expo start --go --lan
```

Sign in as an eligible student or individually assigned supervisor and open Notifications. Send an announcement from the manager dashboard and refresh the inbox. Verify title, message and priority, then read it on the phone and confirm the read state on Web. Repeat with a Web read and verify it on the phone. Remote push delivery is not part of these acceptance criteria.
