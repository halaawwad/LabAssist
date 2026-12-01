import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

describe("workshop attendance PostgreSQL", () => {
  const db = new PrismaClient();
  afterAll(async () => { await db.$disconnect(); });
  it("records decisions, confirms, creates only the absent student's inbox item and deduplicates retries", async () => {
    const sentinel = new Error("rollback attendance fixture");
    try {
      await db.$transaction(async (tx) => {
        const managers = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.accounts WHERE role='WORKSHOP_MANAGER' AND status='ACTIVE' LIMIT 1`;
        const terms = await tx.$queryRaw<{ id: string; day: string }[]>`SELECT id,to_char((clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date,'YYYY-MM-DD') AS day FROM labassist_student.academic_terms WHERE starts_on <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date AND (ends_on IS NULL OR ends_on >= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date) LIMIT 1`;
        const actor = managers[0]?.id; const term = terms[0]?.id; const day = terms[0]?.day;
        if (!actor || !term || !day) throw new Error("Active manager and semester required for integration test");
        const students = await tx.$queryRaw<{ student_id: string }[]>`SELECT e.student_id FROM labassist_student.student_enrollments e WHERE e.term_id=${term}::uuid ORDER BY EXISTS (SELECT 1 FROM labassist_student.project_students m JOIN labassist_student.accounts a ON a.id=m.supervisor_id AND a.status='ACTIVE' WHERE m.student_id=e.student_id AND m.term_id=e.term_id AND m.left_at IS NULL) DESC, e.student_id`;
        if (students.length < 2) throw new Error("At least two enrolled students required for integration test");
        const existing = await tx.$queryRaw<{ count: bigint }[]>`SELECT count(*) FROM labassist_student.workshop_attendance WHERE term_id=${term}::uuid AND day=${day}::date`;
        if (Number(existing[0]?.count) !== 0) throw new Error("Integration test needs an unused current working day");
        const rejects = async (operation: () => Promise<unknown>) => {
          await tx.$executeRawUnsafe("SAVEPOINT attendance_expected_error");
          try { await operation(); throw new Error("Expected operation to fail"); }
          catch (error) { if (error instanceof Error && error.message === "Expected operation to fail") throw error; }
          finally { await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT attendance_expected_error"); }
        };
        await rejects(() => tx.$queryRaw`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,0,${randomUUID()}::uuid)`);
        await rejects(() => tx.$queryRaw`SELECT labassist_student.check_repeated_absence(${actor}::uuid,${students[0]!.student_id}::uuid,${term}::uuid)`);
        await rejects(() => tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${students[0]!.student_id}::uuid,${term}::uuid,${day}::date,${students[0]!.student_id}::uuid,-1,'ABSENT')`);
        const saturday = new Date(`${day}T00:00:00Z`); while (saturday.getUTCDay() !== 6) saturday.setUTCDate(saturday.getUTCDate() - 1);
        const oldDay = new Date(`${day}T00:00:00Z`); oldDay.setUTCDate(oldDay.getUTCDate() - 8); while (oldDay.getUTCDay() >= 5) oldDay.setUTCDate(oldDay.getUTCDate() - 1);
        await rejects(() => tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${actor}::uuid,${term}::uuid,${saturday.toISOString().slice(0, 10)}::date,${students[0]!.student_id}::uuid,-1,'ABSENT')`);
        await rejects(() => tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${actor}::uuid,${term}::uuid,${oldDay.toISOString().slice(0, 10)}::date,${students[0]!.student_id}::uuid,-1,'ABSENT')`);
        const calendar = await tx.$queryRaw<{ revision: number }[]>`SELECT revision FROM labassist_student.workshop_days WHERE term_id=${term}::uuid AND day=${day}::date`;
        await tx.$queryRaw`SELECT labassist_student.set_workshop_day(${actor}::uuid,${term}::uuid,${day}::date,false,NULL,NULL,'existing closure',${calendar[0]?.revision ?? -1}::int)`;
        for (const [index, student] of students.entries()) {
          await tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${student.student_id}::uuid,-1,${index === 0 ? "ABSENT" : "PRESENT"})`;
          if (index === 0) await rejects(() => tx.$queryRaw`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,1,${randomUUID()}::uuid)`);
        }
        const weekday = await tx.$queryRaw<{ is_working: boolean; reason: string }[]>`SELECT is_working,reason FROM labassist_student.workshop_days WHERE term_id=${term}::uuid AND day=${day}::date`;
        expect(weekday[0]).toEqual({ is_working: true, reason: "existing closure" });
        const key = randomUUID();
        const first = await tx.$queryRaw<{ revision: number }[]>`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${students.length}::int,${key}::uuid) AS revision`;
        const retry = await tx.$queryRaw<{ revision: number }[]>`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${students.length}::int,${key}::uuid) AS revision`;
        expect(retry).toEqual(first);
        await rejects(() => tx.$queryRaw`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${students.length}::int,${randomUUID()}::uuid)`);
        const getNotices = () => tx.$queryRaw<{ recipient_id: string; body: string }[]>`SELECT i.recipient_id,r.body FROM labassist_student.notification_inbox i JOIN labassist_student.notification_events n ON n.id=i.event_id JOIN labassist_student.workshop_records r ON r.id=n.workshop_record_id WHERE r.seed_key LIKE ${`attendance-event:${term}:${day}:%`} ORDER BY r.body`;
        const notices = await getNotices();
        expect(notices.map(n => n.recipient_id)).toEqual([students[0]!.student_id]);
        const assigned = await tx.$queryRaw<{ supervisor_id: string }[]>`SELECT m.supervisor_id FROM labassist_student.project_students m JOIN labassist_student.accounts s ON s.id=m.supervisor_id AND s.status='ACTIVE' WHERE m.student_id=${students[0]!.student_id}::uuid AND m.term_id=${term}::uuid AND m.left_at IS NULL`;
        const getSupervisorNotices = () => tx.$queryRaw<{ recipient_id: string; body: string }[]>`SELECT i.recipient_id,r.body FROM labassist_student.notification_inbox i JOIN labassist_student.notification_events n ON n.id=i.event_id JOIN labassist_student.workshop_records r ON r.id=n.workshop_record_id WHERE r.seed_key LIKE ${`attendance-supervisor:${term}:${day}:%`} ORDER BY r.created_at, r.body`;
        expect(assigned).toHaveLength(1);
        expect((await getSupervisorNotices()).map(n => n.recipient_id)).toEqual([assigned[0]!.supervisor_id]);
        const rows = await tx.$queryRaw<{ count: bigint }[]>`SELECT count(*) FROM labassist_student.workshop_attendance WHERE term_id=${term}::uuid AND day=${day}::date`;
        expect(Number(rows[0]?.count)).toBe(students.length);
        await tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${students[0]!.student_id}::uuid,0,'PRESENT')`;
        const changed = await tx.$queryRaw<{ confirmed: boolean }[]>`SELECT confirmed FROM labassist_student.workshop_attendance_confirmations WHERE term_id=${term}::uuid AND day=${day}::date`;
        expect(changed[0]?.confirmed).toBe(false);
        await rejects(() => tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${students[0]!.student_id}::uuid,0,'ABSENT')`);
        const correctionKey = randomUUID();
        const correction = await tx.$queryRaw<{ revision: number }[]>`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${students.length + 2}::int,${correctionKey}::uuid) AS revision`;
        await tx.$queryRaw`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${students.length + 2}::int,${correctionKey}::uuid)`;
        const correctedNotices = await getNotices();
        expect(correctedNotices.map(n => n.body)).toEqual([`Absent on ${day}`, `Attendance corrected to present on ${day}`]);
        expect(correctedNotices.every(n => n.recipient_id === students[0]!.student_id)).toBe(true);
        expect((await getSupervisorNotices()).map(n => n.body)).toEqual([expect.stringContaining("Absent students on "), expect.stringContaining("Attendance correction on ")]);
        const reconfirm = await tx.$queryRaw<{ revision: number }[]>`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${correction[0]!.revision}::int,${randomUUID()}::uuid) AS revision`;
        expect(await getNotices()).toHaveLength(2);
        await tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${students[0]!.student_id}::uuid,1,'ABSENT')`;
        await tx.$queryRaw`SELECT labassist_student.confirm_daily_attendance(${actor}::uuid,${term}::uuid,${day}::date,${reconfirm[0]!.revision + 1}::int,${randomUUID()}::uuid)`;
        expect((await getNotices()).map(n => n.body)).toEqual([`Absent on ${day}`, `Absent on ${day}`, `Attendance corrected to present on ${day}`]);
        throw sentinel;
      }, { timeout: 30000 });
      throw new Error("Fixture should be rolled back");
    } catch (error) { if (error !== sentinel) throw error; }
  });
  it("serializes simultaneous writes for the same attendance day", async () => {
    const first = new Client({ connectionString: process.env.DATABASE_URL });
    const second = new Client({ connectionString: process.env.DATABASE_URL });
    await first.connect(); await second.connect();
    try {
      await first.query("BEGIN"); await second.query("BEGIN");
      const fixture = await first.query<{ manager: string; term: string; day: string; student: string }>(`SELECT
        (SELECT id FROM labassist_student.accounts WHERE role='WORKSHOP_MANAGER' AND status='ACTIVE' LIMIT 1) AS manager,
        e.term_id AS term,to_char((clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date,'YYYY-MM-DD') AS day,e.student_id AS student
        FROM labassist_student.student_enrollments e JOIN labassist_student.academic_terms t ON t.id=e.term_id
        WHERE t.starts_on <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date
          AND (t.ends_on IS NULL OR t.ends_on >= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date) LIMIT 1`);
      const f = fixture.rows[0]; if (!f?.manager) throw new Error("Integration fixture unavailable");
      const existing = await first.query("SELECT 1 FROM labassist_student.workshop_attendance WHERE term_id=$1 AND day=$2::date AND student_id=$3", [f.term, f.day, f.student]);
      if (existing.rowCount) throw new Error("Integration test needs an unrecorded current day");
      const sql = "SELECT labassist_student.save_daily_attendance($1::uuid,$2::uuid,$3::date,$4::uuid,-1,'ABSENT')";
      const args = [f.manager, f.term, f.day, f.student];
      await first.query(sql, args);
      let settled = false;
      const concurrent = second.query(sql, args).then(() => { settled = true; });
      await new Promise(resolve => setTimeout(resolve, 150));
      expect(settled).toBe(false);
      await first.query("ROLLBACK");
      await concurrent;
      expect(settled).toBe(true);
      await second.query("ROLLBACK");
    } finally { await first.end(); await second.end(); }
  }, 30000);
});
