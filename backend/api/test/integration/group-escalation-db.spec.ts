import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";

describe("group absence escalation PostgreSQL", () => {
  const db = new PrismaClient();
  afterAll(async () => { await db.$disconnect(); });
  it("waits for confirmation and delivers the 15th and 20th working-day alerts once", async () => {
    const rollback = new Error("rollback escalation fixture");
    try {
      await db.$transaction(async (tx) => {
        const fixtures = await tx.$queryRaw<{ term: string; project: string; manager: string; head: string }[]>`
          SELECT p.term_id AS term,p.id AS project,
            (SELECT id FROM labassist_student.accounts WHERE role='WORKSHOP_MANAGER' AND status='ACTIVE' LIMIT 1) AS manager,
            (SELECT id FROM labassist_student.accounts WHERE role='DEPARTMENT_HEAD' AND status='ACTIVE' LIMIT 1) AS head
          FROM labassist_student.projects p WHERE EXISTS (SELECT 1 FROM labassist_student.project_students m WHERE m.project_id=p.id AND m.left_at IS NULL AND m.supervisor_id IS NOT NULL) LIMIT 1`;
        const f = fixtures[0];
        if (!f?.manager || !f.head) throw new Error("Active manager, head and assigned group are required");
        await tx.$executeRaw`UPDATE labassist_student.project_students SET joined_at=(clock_timestamp()-interval '45 days') WHERE project_id=${f.project}::uuid AND left_at IS NULL`;
        await tx.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=(clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date-45 WHERE id=${f.term}::uuid`;
        const dates = await tx.$queryRaw<{ day: string }[]>`SELECT to_char(d::date,'YYYY-MM-DD') AS day FROM generate_series((clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date-35,(clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date-1,interval '1 day') d WHERE extract(dow FROM d) BETWEEN 0 AND 4 ORDER BY d LIMIT 20`;
        expect(dates).toHaveLength(20);
        for (const [index, date] of dates.entries()) {
          await tx.$executeRaw`INSERT INTO labassist_student.workshop_days(term_id,day,is_working,updated_by) VALUES(${f.term}::uuid,${date.day}::date,true,${f.manager}::uuid)`;
          await tx.$executeRaw`INSERT INTO labassist_student.workshop_attendance(term_id,day,student_id,status,updated_by) SELECT ${f.term}::uuid,${date.day}::date,m.student_id,'ABSENT',${f.manager}::uuid FROM labassist_student.project_students m WHERE m.project_id=${f.project}::uuid AND m.left_at IS NULL`;
          await tx.$executeRaw`INSERT INTO labassist_student.workshop_attendance_confirmations(term_id,day,confirmed,confirmed_by) VALUES(${f.term}::uuid,${date.day}::date,${index !== 14 && index !== 19},${f.manager}::uuid)`;
        }
        const notices = () => tx.$queryRaw<{ body: string; recipient_id: string }[]>`SELECT r.body,i.recipient_id FROM labassist_student.workshop_records r JOIN labassist_student.notification_events e ON e.workshop_record_id=r.id JOIN labassist_student.notification_inbox i ON i.event_id=e.id WHERE r.seed_key LIKE ${`attendance-escalation:${f.term}:${f.project}:%`} ORDER BY r.seed_key`;
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance_confirmations SET confirmed=false WHERE term_id=${f.term}::uuid AND day=${dates[0]!.day}::date`;
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance SET status='PRESENT' WHERE term_id=${f.term}::uuid AND day=${dates[0]!.day}::date AND student_id=(SELECT student_id FROM labassist_student.project_students WHERE project_id=${f.project}::uuid AND left_at IS NULL ORDER BY student_id LIMIT 1)`;
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance_confirmations SET confirmed=true,revision=revision+1 WHERE term_id=${f.term}::uuid AND day=${dates[0]!.day}::date`;
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance_confirmations SET confirmed=true,revision=revision+1 WHERE term_id=${f.term}::uuid AND day=${dates[19]!.day}::date`;
        expect(await notices()).toHaveLength(0);
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance_confirmations SET confirmed=true,revision=revision+1 WHERE term_id=${f.term}::uuid AND day=${dates[14]!.day}::date`;
        // A present first day resets the streak: its 15th absence is day 16.
        expect(await notices()).toHaveLength(1);
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance_confirmations SET confirmed=false WHERE term_id=${f.term}::uuid AND day=${dates[0]!.day}::date`;
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance SET status='ABSENT' WHERE term_id=${f.term}::uuid AND day=${dates[0]!.day}::date AND student_id=(SELECT student_id FROM labassist_student.project_students WHERE project_id=${f.project}::uuid AND left_at IS NULL ORDER BY student_id LIMIT 1)`;
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance_confirmations SET confirmed=true,revision=revision+1 WHERE term_id=${f.term}::uuid AND day=${dates[0]!.day}::date`;
        const delivered = await notices();
        expect(delivered).toHaveLength(3);
        expect(delivered.every(n => n.recipient_id === f.head && n.body.includes("Responsible supervisors:"))).toBe(true);
        await tx.$executeRaw`UPDATE labassist_student.workshop_attendance_confirmations SET confirmed=true,revision=revision+1 WHERE term_id=${f.term}::uuid AND day=${dates[14]!.day}::date`;
        expect(await notices()).toHaveLength(3);
        throw rollback;
      }, { timeout: 60000 });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  }, 70000);
});
