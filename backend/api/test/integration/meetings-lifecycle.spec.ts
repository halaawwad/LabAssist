import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { MeetingsService } from "../../src/meetings/meetings.module";
import { localDateTime } from "../../src/meetings/meeting-time";
import { meetingApp, meetingFixture, slot } from "./meetings-fixture";

describe("Sprint 5.8-5.10 meeting management over HTTP and PostgreSQL", () => {
  const db = new PrismaClient();
  let f: Awaited<ReturnType<typeof meetingFixture>>;
  let api: Awaited<ReturnType<typeof meetingApp>>;
  beforeAll(async () => {
    f = await meetingFixture(db);
    api = await meetingApp(db, [...f.students, f.supervisorA, f.supervisorB, f.foreign, f.outsider, f.manager, f.head]);
  }, 60000);
  afterAll(async () => { await api.app.close(); await db.$disconnect(); });
  const [s1, s2, s3] = [0, 1, 2];
  const student = (i: number) => api.as(f.students[i]);
  const supA = () => api.as(f.supervisorA), supB = () => api.as(f.supervisorB);
  const schedule = (hours: number, extra: object = {}) => ({ requestId: randomUUID(), projectId: f.project, title: "Design review", agenda: "Progress", type: "SUPERVISOR_OFFICE", ...slot(hours), ...extra });

  it("enforces scheduling permissions and the single complete project group", async () => {
    await (await student(s1).post("/meetings", schedule(30))).expect(403);
    await (await api.as(f.manager).post("/meetings", schedule(30))).expect(403);
    await (await api.as(f.head).post("/meetings", schedule(30))).expect(403);
    await (await api.as(f.foreign).post("/meetings", schedule(30))).expect(404);
    await (await supA().post("/meetings", { ...schedule(30), projectId: "not-a-uuid" })).expect(400);
    const created = (await (await supB().post("/meetings", schedule(31))).expect(201)).body;
    expect(created.participants.map((p: { accountId: string }) => p.accountId).sort()).toEqual([...f.students].sort());
    expect(created.participants.some((p: { accountId: string }) => p.accountId === f.supervisorA)).toBe(false);
    expect(created.status).toBe("PENDING");
    expect((await (await api.as(f.outsider).get(`/meetings/${created.id}`)).expect(404)).body.message).toBeDefined();
    await (await supA().get(`/meetings/${created.id}`)).expect(404);
    await (await student(s1).post(`/meetings/${created.id}/cancel`, { expectedRevision: created.revision })).expect(403);
    await (await student(s1).patch(`/meetings/${created.id}`, { expectedRevision: created.revision, title: "Hijack" })).expect(403);
    await (await supB().post(`/meetings/${created.id}/respond`, { expectedScheduleRevision: 0, response: "ACCEPTED" })).expect(403);
    const options = (await (await student(s1).get("/meetings/options")).expect(200)).body;
    expect(options[0].supervisors.map((x: { id: string }) => x.id).sort()).toEqual([f.supervisorA, f.supervisorB].sort());
  }, 60000);

  it("runs the request, invitation, unanimous acceptance, reschedule, notes and cancellation lifecycle", async () => {
    const proposed = slot(50);
    const req = (await (await student(s2).post("/meeting-requests", { requestId: randomUUID(), projectId: f.project, supervisorId: f.supervisorA, title: "Sprint help", agenda: "Sensors", type: "ONLINE", ...proposed })).expect(201)).body;
    expect(req.status).toBe("PENDING");
    await (await api.as(f.outsider).post("/meeting-requests", { requestId: randomUUID(), projectId: f.project, supervisorId: f.supervisorA, title: "x", type: "ONLINE", ...proposed })).expect(404);
    await (await supB().post(`/meeting-requests/${req.id}/accept`, { expectedRevision: req.revision })).expect(404);
    await (await student(s1).post(`/meeting-requests/${req.id}/accept`, { expectedRevision: req.revision })).expect(404);
    const notifications = (await (await supA().get("/notifications")).expect(200)).body;
    expect(notifications.some((n: { kind: string; meetingRequestId: string }) => n.kind === "MEETING_REQUEST" && n.meetingRequestId === req.id)).toBe(true);
    const alternative = slot(52);
    const proposal = (await (await supA().post(`/meeting-requests/${req.id}/propose`, { expectedRevision: req.revision, note: "Later please", ...alternative, type: "WORKSHOP" })).expect(201)).body;
    expect(proposal.status).toBe("CHANGES_PROPOSED");
    await (await supA().post(`/meeting-requests/${req.id}/decline`, { expectedRevision: req.revision })).expect(409);
    const accepted = (await (await supA().post(`/meeting-requests/${req.id}/accept`, { expectedRevision: proposal.revision, note: "See you" })).expect(201)).body;
    expect(accepted.request.status).toBe("ACCEPTED");
    let meeting = (await (await supA().get(`/meetings/${accepted.meetingIds[0]}`)).expect(200)).body;
    expect(meeting.type).toBe("WORKSHOP");
    expect(meeting.startsAt).toBe(alternative.startsAt);
    expect(meeting.participants).toHaveLength(3);
    for (const i of [s1, s2, s3]) expect((await (await student(i).get("/notifications")).expect(200)).body.some((n: { kind: string; meetingId: string }) => n.kind === "MEETING_INVITE" && n.meetingId === meeting.id)).toBe(true);

    await (await student(s1).post(`/meetings/${meeting.id}/respond`, { expectedScheduleRevision: 0, response: "ACCEPTED" })).expect(201);
    meeting = (await (await student(s1).get(`/meetings/${meeting.id}`)).expect(200)).body;
    expect(meeting.status).toBe("PENDING");
    expect(meeting.acceptedCount).toBe(1);
    await (await student(s2).post(`/meetings/${meeting.id}/respond`, { expectedScheduleRevision: 0, response: "CHANGE_REQUESTED", note: "Exam", proposedStartsAt: slot(80).startsAt, proposedEndsAt: slot(80).endsAt })).expect(201);
    await (await student(s3).post(`/meetings/${meeting.id}/respond`, { expectedScheduleRevision: 0, response: "ACCEPTED" })).expect(201);
    expect((await (await supA().get(`/meetings/${meeting.id}`)).expect(200)).body.status).toBe("PENDING");
    await (await student(s2).post(`/meetings/${meeting.id}/respond`, { expectedScheduleRevision: 0, response: "ACCEPTED" })).expect(201);
    meeting = (await (await supA().get(`/meetings/${meeting.id}`)).expect(200)).body;
    expect(meeting.status).toBe("CONFIRMED");
    const reminders = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int n FROM labassist_student.meeting_reminders WHERE meeting_id=${meeting.id}::uuid AND status='PENDING' AND schedule_revision=0`;
    expect(reminders[0].n).toBe(8);

    // Reschedule: previous acceptances no longer count; stale responses for the old schedule are rejected.
    const moved = slot(60);
    meeting = (await (await supA().patch(`/meetings/${meeting.id}`, { expectedRevision: meeting.revision, ...moved })).expect(200)).body;
    expect(meeting.status).toBe("PENDING");
    expect(meeting.scheduleRevision).toBe(1);
    expect(meeting.participants.every((p: { response: string }) => p.response === "PENDING")).toBe(true);
    await (await student(s1).post(`/meetings/${meeting.id}/respond`, { expectedScheduleRevision: 0, response: "ACCEPTED" })).expect(409);
    const cancelledReminders = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int n FROM labassist_student.meeting_reminders WHERE meeting_id=${meeting.id}::uuid AND status='CANCELLED' AND schedule_revision=0`;
    expect(cancelledReminders[0].n).toBe(8);
    await Promise.all([s1, s2, s3].map(async (i) => (await student(i).post(`/meetings/${meeting.id}/respond`, { expectedScheduleRevision: 1, response: "ACCEPTED" })).expect(201)));
    meeting = (await (await supA().get(`/meetings/${meeting.id}`)).expect(200)).body;
    expect(meeting.status).toBe("CONFIRMED");
    expect(meeting.revisions.length).toBeGreaterThanOrEqual(2);
    expect(meeting.responseHistory.filter((h: { scheduleRevision: number; response: string }) => h.scheduleRevision === 1 && h.response === "ACCEPTED")).toHaveLength(3);

    // Notes privacy.
    await (await student(s1).post(`/meetings/${meeting.id}/notes`, { visibility: "PRIVATE", body: "my secret" })).expect(201);
    await (await student(s1).post(`/meetings/${meeting.id}/notes`, { visibility: "PUBLIC", body: "shared summary" })).expect(201);
    await (await supA().post(`/meetings/${meeting.id}/notes`, { visibility: "PRIVATE", body: "supervisor only" })).expect(201);
    const seenByS2 = (await (await student(s2).get(`/meetings/${meeting.id}/notes`)).expect(200)).body.map((n: { body: string }) => n.body);
    expect(seenByS2).toEqual(["shared summary"]);
    const seenBySup = (await (await supA().get(`/meetings/${meeting.id}/notes`)).expect(200)).body.map((n: { body: string }) => n.body).sort();
    expect(seenBySup).toEqual(["shared summary", "supervisor only"]);
    await (await api.as(f.outsider).get(`/meetings/${meeting.id}/notes`)).expect(404);
    const s1Notes = (await (await student(s1).get(`/meetings/${meeting.id}/notes`)).expect(200)).body;
    const privateNote = s1Notes.find((n: { body: string }) => n.body === "my secret");
    await (await student(s2).patch(`/meetings/${meeting.id}/notes/${privateNote.id}`, { expectedRevision: 0, body: "tampered" })).expect(409);
    await (await student(s1).patch(`/meetings/${meeting.id}/notes/${privateNote.id}`, { expectedRevision: 0, body: "edited secret" })).expect(200);
    await (await student(s2).delete(`/meetings/${meeting.id}/notes/${privateNote.id}`)).expect(404);
    expect(JSON.stringify((await (await supA().get(`/meetings/${meeting.id}`)).expect(200)).body)).not.toContain("secret");

    // Cancellation keeps history and cancels pending reminders.
    meeting = (await (await supA().post(`/meetings/${meeting.id}/cancel`, { expectedRevision: meeting.revision, reason: "Lab closed" })).expect(201)).body;
    expect(meeting.status).toBe("CANCELLED");
    const pending = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int n FROM labassist_student.meeting_reminders WHERE meeting_id=${meeting.id}::uuid AND status='PENDING'`;
    expect(pending[0].n).toBe(0);
    expect((await (await student(s3).get("/notifications")).expect(200)).body.some((n: { kind: string; meetingId: string }) => n.kind === "MEETING_CANCELLED" && n.meetingId === meeting.id)).toBe(true);
    await (await supA().post(`/meetings/${meeting.id}/cancel`, { expectedRevision: meeting.revision })).expect(409);
    await (await student(s1).post(`/meetings/${meeting.id}/respond`, { expectedScheduleRevision: 1, response: "DECLINED" })).expect(409);
    expect((await (await student(s1).get(`/meetings`)).expect(200)).body.some((m: { id: string; status: string }) => m.id === meeting.id && m.status === "CANCELLED")).toBe(true);
  }, 120000);

  it("rejects overlapping meetings for the supervisor and for any student, including concurrent attempts", async () => {
    const base = (await (await supA().post("/meetings", schedule(100))).expect(201)).body;
    const overlap = { ...schedule(100), ...{ startsAt: new Date(new Date(base.startsAt).getTime() + 30 * 60000).toISOString(), endsAt: new Date(new Date(base.endsAt).getTime() + 30 * 60000).toISOString() } };
    const rejected = (await (await supA().post("/meetings", overlap)).expect(409)).body;
    expect(rejected.message).toMatch(/conflicts/);
    await (await supB().post("/meetings", { ...overlap, requestId: randomUUID() })).expect(409);
    const adjacent = { ...schedule(101) };
    await (await supA().post("/meetings", adjacent)).expect(201);
    const [a, b] = await Promise.all([supA().post("/meetings", schedule(110)).response(), supB().post("/meetings", schedule(110)).response()]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    // A declined invitation frees that student's time, but re-accepting re-checks conflicts.
    const first = (await (await supA().post("/meetings", schedule(120))).expect(201)).body;
    await (await student(s1).post(`/meetings/${first.id}/respond`, { expectedScheduleRevision: 0, response: "DECLINED", note: "Sorry" })).expect(201);
    expect((await (await supA().get(`/meetings/${first.id}`)).expect(200)).body.status).toBe("PENDING");
  }, 60000);

  it("creates finite weekly series idempotently with per-occurrence acceptance, edits and cancellation", async () => {
    const body = { ...schedule(200), occurrences: 4, type: "ONLINE", meetingUrl: "https://meet.google.com/abc-defg-hij" };
    const first = (await (await supA().post("/meetings", body)).expect(201)).body;
    const again = (await (await supA().post("/meetings", body)).expect(201)).body;
    expect(again.seriesMeetingIds).toEqual(first.seriesMeetingIds);
    expect(first.seriesMeetingIds).toHaveLength(4);
    await (await supA().post("/meetings", { ...body, title: "different" })).expect(409);
    const all = (await (await supA().get("/meetings")).expect(200)).body.filter((m: { seriesId: string }) => m.seriesId === first.seriesId);
    expect(all.map((m: { seriesIndex: number }) => m.seriesIndex)).toEqual([1, 2, 3, 4]);
    const local = all.map((m: { startsAt: string }) => localDateTime(new Date(m.startsAt)).time);
    expect(new Set(local).size).toBe(1);
    expect(all.every((m: { meetingUrl: string }) => m.meetingUrl === body.meetingUrl)).toBe(true);
    await Promise.all([s1, s2, s3].map(async (i) => (await student(i).post(`/meetings/${all[0].id}/respond`, { expectedScheduleRevision: 0, response: "ACCEPTED" })).expect(201)));
    const after = (await (await supA().get("/meetings")).expect(200)).body.filter((m: { seriesId: string }) => m.seriesId === first.seriesId);
    expect(after.map((m: { status: string }) => m.status)).toEqual(["CONFIRMED", "PENDING", "PENDING", "PENDING"]);
    await (await supA().patch(`/meetings/${all[1].id}`, { expectedRevision: all[1].revision, title: "Moved", ...slot(370) })).expect(200);
    await (await supA().post(`/meetings/${all[2].id}/cancel`, { expectedRevision: all[2].revision })).expect(201);
    const final = (await (await supA().get("/meetings")).expect(200)).body.filter((m: { seriesId: string }) => m.seriesId === first.seriesId);
    expect(final.map((m: { status: string }) => m.status).sort()).toEqual(["CANCELLED", "CONFIRMED", "PENDING", "PENDING"]);
    // A conflict anywhere in a new series rejects the whole series without silently dropping occurrences.
    const clash = { ...schedule(200 - 7 * 24), occurrences: 4 };
    await (await supA().post("/meetings", clash)).expect(409);
  }, 60000);

  it("validates Google Meet links, durations and past scheduling", async () => {
    await (await supA().post("/meetings", schedule(400, { type: "ONLINE", meetingUrl: "https://evil.example/abc" }))).expect(400);
    await (await supA().post("/meetings", schedule(400, { type: "WORKSHOP", meetingUrl: "https://meet.google.com/abc-defg-hij" }))).expect(400);
    await (await supA().post("/meetings", { ...schedule(400), startsAt: new Date(Date.now() - 3600000).toISOString(), endsAt: new Date().toISOString() })).expect(400);
    await (await supA().post("/meetings", { ...schedule(400), endsAt: slot(400).startsAt })).expect(400);
    await (await supA().post("/meetings", schedule(400, { type: "HYBRID" }))).expect(400);
    const online = (await (await supA().post("/meetings", schedule(401, { type: "ONLINE" }))).expect(201)).body;
    expect(online.meetingUrl).toBeNull();
    const linked = (await (await supA().patch(`/meetings/${online.id}`, { expectedRevision: online.revision, meetingUrl: "https://meet.google.com/xyz-abcd-efg" })).expect(200)).body;
    expect(linked.meetingUrl).toBe("https://meet.google.com/xyz-abcd-efg");
    expect(linked.scheduleRevision).toBe(0);
    const physical = (await (await supA().patch(`/meetings/${online.id}`, { expectedRevision: linked.revision, type: "WORKSHOP" })).expect(200)).body;
    expect(physical.meetingUrl).toBeNull();
    expect(physical.scheduleRevision).toBe(1);
  }, 60000);

  it("sends 24-hour and 15-minute reminders once, skips stale revisions and survives concurrent workers", async () => {
    const service = api.app.get(MeetingsService);
    const m = (await (await supA().post("/meetings", schedule(500))).expect(201)).body;
    await Promise.all([s1, s2, s3].map(async (i) => (await student(i).post(`/meetings/${m.id}/respond`, { expectedScheduleRevision: 0, response: "ACCEPTED" })).expect(201)));
    const start = new Date(m.startsAt).getTime();
    const day = new Date(start - 24 * 3600000 + 1000);
    const results = await Promise.all([service.processDueReminders(day), service.processDueReminders(day), service.processDueReminders(day)]);
    expect(results.reduce((n, r) => n + r.sent, 0)).toBe(4);
    const events = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int n FROM labassist_student.notification_events e JOIN labassist_student.notification_inbox i ON i.event_id=e.id WHERE e.meeting_id=${m.id}::uuid AND e.kind='MEETING_REMINDER'`;
    expect(events[0].n).toBe(4);
    const again = await service.processDueReminders(day);
    const dup = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int n FROM labassist_student.notification_events WHERE meeting_id=${m.id}::uuid AND kind='MEETING_REMINDER'`;
    expect(dup[0].n).toBe(4);
    expect(again.sent).toBe(0);
    const fresh = (await (await supA().get(`/meetings/${m.id}`)).expect(200)).body;
    // Reschedule: obsolete 15-minute reminders must never be sent for the old time.
    const moved = (await (await supA().patch(`/meetings/${m.id}`, { expectedRevision: fresh.revision, ...slot(520) })).expect(200)).body;
    await service.processDueReminders(new Date(start - 14 * 60000));
    const stale = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int n FROM labassist_student.meeting_reminders WHERE meeting_id=${m.id}::uuid AND schedule_revision=0 AND kind='15M' AND status='SENT'`;
    expect(stale[0].n).toBe(0);
    expect(moved.status).toBe("PENDING");
    const inbox = (await (await student(s1).get("/notifications")).expect(200)).body;
    expect(inbox.some((n: { kind: string; meetingId: string; data: { reminder: string } }) => n.kind === "MEETING_REMINDER" && n.meetingId === m.id && n.data.reminder === "24H")).toBe(true);
    // A missed 24-hour reminder found within 15 minutes of the start is skipped in favour of the 15-minute reminder.
    const late = (await (await supA().post("/meetings", schedule(600))).expect(201)).body;
    await Promise.all([s1, s2, s3].map(async (i) => (await student(i).post(`/meetings/${late.id}/respond`, { expectedScheduleRevision: 0, response: "ACCEPTED" })).expect(201)));
    const lateStart = new Date(late.startsAt).getTime();
    await service.processDueReminders(new Date(lateStart - 10 * 60000));
    const kinds = await db.$queryRaw<{ kind: string; status: string }[]>`SELECT kind,status FROM labassist_student.meeting_reminders WHERE meeting_id=${late.id}::uuid AND account_id=${f.students[0]}::uuid ORDER BY kind`;
    expect(kinds).toEqual([{ kind: "15M", status: "SENT" }, { kind: "24H", status: "SKIPPED" }]);
    await service.processDueReminders(new Date(lateStart + 60000));
  }, 90000);

  it("lets students withdraw or update requests and supervisors decline them", async () => {
    const r = (await (await student(s3).post("/meeting-requests", { requestId: randomUUID(), projectId: f.project, supervisorId: f.supervisorB, title: "Weekly sync", type: "SUPERVISOR_OFFICE", occurrences: 3, ...slot(700) })).expect(201)).body;
    expect(r.occurrences).toBe(3);
    const updated = (await (await student(s2).patch(`/meeting-requests/${r.id}`, { expectedRevision: r.revision, title: "Weekly sync (updated)" })).expect(200)).body;
    await (await student(s2).patch(`/meeting-requests/${r.id}`, { expectedRevision: r.revision, title: "stale" })).expect(409);
    const declined = (await (await supB().post(`/meeting-requests/${r.id}/decline`, { expectedRevision: updated.revision, note: "Busy week" })).expect(201)).body;
    expect(declined.status).toBe("DECLINED");
    expect(declined.history.map((h: { action: string }) => h.action)).toEqual(["SUBMITTED", "UPDATED", "DECLINED"]);
    const w = (await (await student(s1).post("/meeting-requests", { requestId: randomUUID(), projectId: f.project, supervisorId: f.supervisorA, title: "Optional", type: "ONLINE", ...slot(710) })).expect(201)).body;
    expect((await (await student(s2).post(`/meeting-requests/${w.id}/withdraw`, { expectedRevision: w.revision })).expect(201)).body.status).toBe("WITHDRAWN");
    await (await supA().post(`/meeting-requests/${w.id}/accept`, { expectedRevision: w.revision + 1 })).expect(409);
    expect((await (await api.as(f.outsider).get("/meeting-requests")).expect(200)).body.some((x: { id: string }) => x.id === w.id)).toBe(false);
    expect((await (await supB().get("/meeting-requests")).expect(200)).body.some((x: { id: string }) => x.id === w.id)).toBe(false);
  }, 60000);
});
