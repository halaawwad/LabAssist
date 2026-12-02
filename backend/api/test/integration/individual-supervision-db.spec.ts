import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { attendanceFixture } from "./attendance-fixture";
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
        const fixture = await attendanceFixture(tx);
        const memberships = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.project_students WHERE project_id=${fixture.project}::uuid ORDER BY student_id LIMIT 1`;
        const f = { id: memberships[0]!.id, supervisor_id: fixture.supervisor, foreign_id: fixture.foreign };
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
        const fixture = await attendanceFixture(tx);
        const projects = await tx.$queryRaw<{ updated: string }[]>`SELECT to_jsonb(updated_at) #>> '{}' AS updated FROM labassist_student.projects WHERE id=${fixture.project}::uuid`;
        const f = { project: fixture.project, first: fixture.supervisor, head: fixture.head, term: fixture.term, title: "Fixture project", updated: projects[0]!.updated };
        const second = fixture.foreign;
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
