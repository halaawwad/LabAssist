# Sprint 5.8–5.10: Meetings, calendar, notes and reminders

Scope: meeting management (5.8), the calendar with weekly recurrence (5.9), and meeting notes with in-app notifications and reminders (5.10), for Student and Supervisor accounts on Web and Mobile. Workshop Managers and Department Heads cannot create or join meetings.

## Data model

Migration `20261207000100_meeting_management` is forward-only and additive. It does not edit any earlier migration.

- `meetings` gains `meeting_type` (`ONLINE`, `WORKSHOP`, `SUPERVISOR_OFFICE`), the series link (`series_id`, `series_index`), the originating request (`request_id`), `schedule_revision`, and cancellation history (`cancelled_at`, `cancelled_by`, `cancel_reason`).
- `meeting_participants` gains `CHANGE_REQUESTED` responses, a response note, the schedule revision the answer refers to, and an optional proposed time and type.
- New tables:
  - `meeting_series`: finite weekly series.
  - `meeting_requests` and `meeting_request_history`: student requests.
  - `meeting_revisions`: snapshots written by a trigger, with existing rows backfilled.
  - `meeting_response_history`.
  - `meeting_notes`.
  - `meeting_reminders`: unique per meeting, account, kind and schedule revision.
- `notification_events` gains `meeting_request_id` and these kinds: `MEETING_REQUEST`, `MEETING_REQUEST_RESPONSE`, `MEETING_CONFIRMED`, `MEETING_RESCHEDULED`, `MEETING_CANCELLED` and `MEETING_REMINDER`.
- Trigger `meeting_project_scope`: a typed meeting's organizer must supervise the project.
- Trigger `meeting_guard` (legacy): new meetings are future and `SCHEDULED`.

## Lifecycle

1. Only a supervisor of the project schedules a meeting.
   - A meeting always invites the complete project group. The participant list is a snapshot of the group's active students when the meeting is scheduled.
   - A student added to the group afterwards is invited to new meetings, not to ones already scheduled.
2. Students can also request a meeting on behalf of their group (`/v1/meeting-requests`). The supervisor can:
   - accept it, which schedules it;
   - suggest another time, which sets the request to `CHANGES_PROPOSED`;
   - decline it with a note.

   The requesting group can edit or withdraw the request while it is open.
3. A meeting's status is computed: `PENDING` until every invited student has `ACCEPTED`, then `CONFIRMED`.
   - A student may accept, decline with an apology, or request a change with an optional proposed time and type.
   - Every answer carries `expectedScheduleRevision`, so a stale answer gets 409.
4. Changing the date, time or type of a meeting bumps `schedule_revision`, resets every answer to `PENDING`, cancels pending reminders and notifies `MEETING_RESCHEDULED`.
   - Title, agenda, location or link changes notify `MEETING_UPDATED` and keep the answers.
5. Only the organizer cancels.
   - A cancelled meeting stays visible with its reason and history.
   - Cancelled and past meetings are read-only.
6. All writes use `expectedRevision` optimistic concurrency. Creation uses a client `requestId`, so a retried request returns the same result instead of creating a duplicate.

## Conflicts (reservation policy)

- Before scheduling, rescheduling, accepting a request, or accepting an invitation, the server takes `pg_advisory_xact_lock(7262, hashtext(account))` for the supervisor and every student, in sorted order. It then checks for overlapping non-cancelled meetings.
- Pending meetings reserve time as well as confirmed ones, so two pending invitations cannot be double-booked.
- A student who declined a meeting is not blocked by it. The organizer is always blocked.
- On a clash the API returns 409 with `The selected time conflicts with another meeting. Choose another time.` and the conflicting slots, without private details.
- Concurrent creation is tested: parallel requests for the same slot yield exactly one success.

## Calendar and recurrence

- All times are stored as UTC instants and shown in `Asia/Hebron`.
- Recurrence is weekly only and finite, from 2 to 26 occurrences.
- Each occurrence keeps the same local wall-clock time across daylight-saving changes. This is tested across 2025-10-25.
- Each occurrence is a normal meeting with its own answers, so students can accept or decline individual weeks.
- A conflict in any occurrence rejects the whole series.
- The Web month view starts on Saturday. The Mobile view has a month grid with a day agenda plus list tabs: upcoming, invitations, requests, previous and cancelled.

## Google Meet (manual)

There is no Google OAuth and no Calendar API.

- For an online meeting the supervisor gets an "Open Google Meet" button (`https://meet.google.com/`).
- The supervisor can paste a link. It is validated server-side against `^https://meet.google.com/xxx-yyyy-zzz(?query)?$`.
- Links are cleared for non-online meetings and hidden after cancellation.
- On Web the supervisor can share the link into a group conversation through the existing messaging API.

## Notes

- Notes are `PRIVATE` (author only) or `PUBLIC` (visible to meeting participants).
- Only the author edits, deletes or changes visibility, with `expectedRevision`.
- Access is enforced in SQL, not only in the UI.

## Notifications and reminders

- Notifications are in-app only, with no email or push. They are idempotent through `event_key`.
- Kinds: invite, updated, rescheduled, cancelled, response, request, request response, confirmed and reminder.
- Web (student and supervisor) and Mobile notification centres show bilingual titles and open Meetings.

`MeetingReminderWorker` sends reminders 24 hours and 15 minutes before a meeting:

- Reminder rows are claimed with `FOR UPDATE SKIP LOCKED`, which is safe with several API instances and across restarts.
- A row is skipped unless all of these hold:
  - the meeting is confirmed;
  - the schedule revision still matches;
  - the meeting is still in the future;
  - for the 24-hour reminder, the start is more than 15 minutes away.
- The worker runs every 30 seconds. `MEETING_REMINDER_INTERVAL_MS` overrides the interval.
- It is off under `NODE_ENV=test` unless `MEETING_REMINDERS_ENABLED=true`. Set `MEETING_REMINDERS_ENABLED=false` to disable it on an instance.

## API summary (`/v1`)

| Method | Path | Who |
| --- | --- | --- |
| GET | `/meetings/options` | Student and supervisor: projects, supervisors and students they may use |
| GET | `/meetings?from&to` | Participants |
| POST | `/meetings` | Project supervisor |
| GET, PATCH | `/meetings/:id` | Participants; PATCH for the organizer |
| POST | `/meetings/:id/cancel` | Organizer |
| POST | `/meetings/:id/respond` | Invited student |
| GET, POST | `/meetings/:id/notes` | Participants |
| PATCH, DELETE | `/meetings/:id/notes/:noteId` | Author |
| GET, POST | `/meeting-requests` | Group students and their supervisor (POST: student) |
| GET, PATCH | `/meeting-requests/:id` | PATCH: requesting group while open |
| POST | `/meeting-requests/:id/withdraw` | Requesting group |
| POST | `/meeting-requests/:id/accept`, `/propose`, `/decline` | Addressed supervisor |

## Tests

- `test/integration/meetings-lifecycle.spec.ts` covers:
  - permissions for all four roles;
  - the full lifecycle;
  - conflicts, including concurrent scheduling;
  - series;
  - Meet URL validation;
  - reminders;
  - requests.
- `test/unit/meeting-time.spec.ts` covers time-zone and DST handling and the validators.
- `jest.sprint5.config.cjs` is the coverage gate for `src/meetings`.
- Web tests: `tools/frontend-quality/sprint5-web-tests`, for the shared `MeetingsWeb` and the time helpers.
- Mobile tests: `tools/frontend-quality/sprint5-native-tests`, for `LiveMeetings`.
- `test/load/meetings.k6.js` is a load and same-slot contention scenario for a disposable API.
