import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { Role } from "../../src/common/security/identity";
import { NotificationsService } from "../../src/notifications/notifications.module";
import { attendanceFixture } from "./attendance-fixture";

describe("recipient notification inbox PostgreSQL", () => {
  const db = new PrismaClient();
  afterAll(async () => { await db.$disconnect(); });
  it("isolates recipients and persists reads while retaining separate absence and correction events", async () => {
    const rollback = new Error("rollback notification fixture");
    try {
      await db.$transaction(async tx => {
        const f = await attendanceFixture(tx);
        const service = new NotificationsService(tx as never);
        const student = { id: f.students[0], role: Role.STUDENT } as never;
        const other = { id: f.students[1], role: Role.STUDENT } as never;
        const supervisor = { id: f.supervisor, role: Role.SUPERVISOR } as never;
        await tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${f.manager}::uuid,${f.term}::uuid,${f.day}::date,${f.students[0]}::uuid,-1,'ABSENT')`;
        await tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${f.manager}::uuid,${f.term}::uuid,${f.day}::date,${f.students[1]}::uuid,-1,'PRESENT')`;
        await tx.$queryRaw`SELECT labassist_student.confirm_daily_attendance(${f.manager}::uuid,${f.term}::uuid,${f.day}::date,2,${randomUUID()}::uuid)`;
        const original = await service.list(student);
        expect(original).toHaveLength(1);
        expect(original[0].body).toContain("Absent on ");
        expect(original[0].readAt).toBeNull();
        expect(await service.list(other)).toHaveLength(0);
        await expect(service.markRead(other, original[0].id)).rejects.toMatchObject({ status: 404 });
        await service.markRead(student, original[0].id);
        const read = await service.list(student);
        expect(read[0].readAt).toBeTruthy();
        const readAt = read[0].readAt;
        await service.markRead(student, original[0].id);
        expect((await service.list(student))[0].readAt).toEqual(readAt);
        await tx.$queryRaw`SELECT labassist_student.save_daily_attendance(${f.manager}::uuid,${f.term}::uuid,${f.day}::date,${f.students[0]}::uuid,0,'PRESENT')`;
        await tx.$queryRaw`SELECT labassist_student.confirm_daily_attendance(${f.manager}::uuid,${f.term}::uuid,${f.day}::date,4,${randomUUID()}::uuid)`;
        const corrected = await service.list(student);
        expect(corrected).toHaveLength(2);
        expect(corrected.map(n => n.body)).toEqual(expect.arrayContaining([expect.stringContaining("Absent on"), expect.stringContaining("corrected to present")]));
        expect(corrected[0].createdAt.getTime()).toBeGreaterThanOrEqual(corrected[1].createdAt.getTime());
        expect(await service.markAllRead(student)).toEqual({ count: 1 });
        expect((await service.list(student)).every(n => n.readAt)).toBe(true);
        expect((await service.list(supervisor)).some(n => !n.readAt)).toBe(true);
        throw rollback;
      }, { timeout: 30000 });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  }, 40000);
});
