import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { Role } from "../../src/common/security/identity";
import { SupervisorAttendanceService } from "../../src/workshop-attendance/supervisor-attendance.service";
import { DepartmentProjectService } from "../../src/project-work/department-project.controller";

describe("individual supervision PostgreSQL", () => {
  const db = new PrismaClient();
  afterAll(async () => { await db.$disconnect(); });
  it("persists a project supervisor on an existing membership and rejects a foreign supervisor", async () => {
    const rollback = new Error("rollback fixture");
    try {
      await db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ id: string; supervisor_id: string; foreign_id: string }[]>`
          SELECT m.id, s.supervisor_id, a.id AS foreign_id
          FROM labassist_student.project_students m
          JOIN labassist_student.project_supervisors s ON s.project_id=m.project_id
          JOIN labassist_student.accounts a ON NOT EXISTS (
            SELECT 1 FROM labassist_student.project_supervisors x WHERE x.project_id=m.project_id AND x.supervisor_id=a.id)
          WHERE m.left_at IS NULL LIMIT 1`;
        const f = rows[0];
        if (!f) throw new Error("An existing project membership and unrelated account are required");
        await tx.$executeRaw`UPDATE labassist_student.project_students SET supervisor_id=${f.supervisor_id}::uuid WHERE id=${f.id}::uuid`;
        const saved = await tx.$queryRaw<{ supervisor_id: string }[]>`SELECT supervisor_id FROM labassist_student.project_students WHERE id=${f.id}::uuid`;
        expect(saved[0]?.supervisor_id).toBe(f.supervisor_id);
        await tx.$executeRawUnsafe("SAVEPOINT invalid_supervisor");
        await expect(tx.$executeRaw`UPDATE labassist_student.project_students SET supervisor_id=${f.foreign_id}::uuid WHERE id=${f.id}::uuid`).rejects.toThrow();
        await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT invalid_supervisor");
        throw rollback;
      });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  });
  it("isolates attendance access for two individually assigned supervisors in one project", async () => {
    const rollback = new Error("rollback multi-supervisor fixture");
    try {
      await db.$transaction(async (tx) => {
        const projects = await tx.$queryRaw<{ project: string; first: string; head: string; term: string; title: string; updated: string }[]>`SELECT p.id AS project,s.supervisor_id AS first,p.formed_by AS head,p.term_id AS term,p.name AS title,to_jsonb(p.updated_at) #>> '{}' AS updated FROM labassist_student.projects p JOIN labassist_student.project_supervisors s ON s.project_id=p.id WHERE (SELECT count(*) FROM labassist_student.project_students m WHERE m.project_id=p.id AND m.left_at IS NULL)>=2 LIMIT 1`;
        const f = projects[0]; if (!f) throw new Error("Two-student project fixture required");
        // The local fixture is a demo term; make it eligible only within this rollback.
        await tx.$executeRaw`UPDATE labassist_student.academic_terms SET is_demo=false WHERE id=${f.term}::uuid`;
        const email = `test-${randomUUID()}@najah.edu`;
        const inserted = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.accounts(role,full_name,email,status,password_hash,activated_at,created_by,employee_number)
          SELECT 'SUPERVISOR','Test supervisor',${email},'ACTIVE',a.password_hash,a.activated_at,${f.head}::uuid,
            (SELECT n::text FROM generate_series(1000,9999) n WHERE NOT EXISTS(SELECT 1 FROM labassist_student.accounts x WHERE x.employee_number=n::text) LIMIT 1)
          FROM labassist_student.accounts a WHERE a.id=${f.first}::uuid RETURNING id`;
        const second = inserted[0]!.id;
        await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${f.project}::uuid,${second}::uuid)`;
        const members = await tx.$queryRaw<{ student_id: string }[]>`SELECT student_id FROM labassist_student.project_students WHERE project_id=${f.project}::uuid AND left_at IS NULL ORDER BY student_id`;
        const groups = new DepartmentProjectService({ $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } as never);
        const input = { title: f.title, projectNumber: `TEST-${randomUUID()}`, termId: f.term, studentIds: members.map(m => m.student_id), supervisorIds: [f.first, second], studentSupervisors: members.map((m, index) => ({ studentId: m.student_id, supervisorId: index === 0 ? second : f.first })), confirmedTransfer: false };
        await expect(groups.save({ id: f.head, role: Role.DEPARTMENT_HEAD } as never, { ...input, supervisorIds: [f.first, f.head], studentSupervisors: members.map((m, index) => ({ studentId: m.student_id, supervisorId: index === 0 ? f.head : f.first })) }, f.project, f.updated)).rejects.toMatchObject({ status: 400 });
        await groups.save({ id: f.head, role: Role.DEPARTMENT_HEAD } as never, input, f.project, f.updated);
        await expect(groups.save({ id: f.head, role: Role.DEPARTMENT_HEAD } as never, input, f.project, f.updated)).rejects.toMatchObject({ status: 409 });
        const service = new SupervisorAttendanceService(tx as never);
        const one = await service.read({ id: f.first, role: Role.SUPERVISOR } as never);
        const two = await service.read({ id: second, role: Role.SUPERVISOR } as never);
        expect(two.map(s => s.id)).toContain(members[0]!.student_id);
        expect(one.map(s => s.id)).not.toContain(members[0]!.student_id);
        expect(two.map(s => s.id)).not.toContain(members[1]!.student_id);
        expect(one.map(s => s.id)).toContain(members[1]!.student_id);
        throw rollback;
      });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  });
});
