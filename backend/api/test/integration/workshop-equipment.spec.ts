import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { attendanceFixture } from "./attendance-fixture";
import { WorkshopEquipmentService } from "../../src/workshop-equipment/workshop-equipment.module";
import { NotificationsService } from "../../src/notifications/notifications.module";
import { Role } from "../../src/common/security/identity";

describe("fixed equipment kit PostgreSQL", () => {
  const db = new PrismaClient();
  const service = new WorkshopEquipmentService(db as never);
  const notifications = new NotificationsService(db as never);
  afterAll(async () => { await db.$disconnect(); });
  it("rejects incomplete kits at transaction commit", async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    await expect(db.$transaction(async tx => {
      await tx.$executeRaw`INSERT INTO labassist_student.workshop_handovers(project_id,issued_by,issued_on,issued_at,fixed_kit) VALUES(${f.project}::uuid,${f.manager}::uuid,current_date,now(),true)`;
    })).rejects.toThrow();
    const rows = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) FROM labassist_student.workshop_handovers WHERE project_id=${f.project}::uuid`;
    expect(Number(rows[0].count)).toBe(0);
  });
  it("enforces handover, concurrency, returns, recipient isolation and notifications", async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    const manager = { id: f.manager, role: Role.WORKSHOP_MANAGER } as never;
    const student = { id: f.students[0], role: Role.STUDENT } as never;
    const supervisor = { id: f.supervisor, role: Role.SUPERVISOR } as never;
    const list = await service.list(manager) as { id: string; handoverId: string | null; status: string; items: { status: string }[] }[];
    expect(list.find(p => p.id === f.project)?.handoverId).toBeNull();
    expect(list.find(p => p.id === f.project)?.status).toBe("NOT_ISSUED");
    expect(list.find(p => p.id === f.project)?.items.map(i => i.status)).toEqual(["NOT_ISSUED", "NOT_ISSUED", "NOT_ISSUED"]);
    await expect(service.list(supervisor)).rejects.toMatchObject({ status: 403 });
    await expect(service.handover(student, f.project, { requestId: randomUUID() })).rejects.toMatchObject({ status: 403 });
    await expect(service.returns(manager, f.project, { requestId: randomUUID(), items: ['Multimeter'] })).rejects.toMatchObject({ status: 400 });
    const issue = { requestId: randomUUID() };
    const first = await service.handover(manager, f.project, issue);
    expect(await service.handover(manager, f.project, issue)).toEqual(first);
    await expect(service.handover(manager, f.project, { requestId: randomUUID() })).rejects.toMatchObject({ status: 409 });
    const kit = await db.$queryRaw<{ name: string }[]>`SELECT name FROM labassist_student.workshop_handover_items WHERE handover_id=${first.id}::uuid ORDER BY name`;
    expect(kit.map(x => x.name)).toEqual(['Hot Glue Gun', 'Multimeter', 'Wire Cutter']);
    const attempts = await Promise.allSettled([service.returns(manager, f.project, { requestId: randomUUID(), items: ['Multimeter'] }), service.returns(manager, f.project, { requestId: randomUUID(), items: ['Multimeter'] })]);
    expect(attempts.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    const partial = await service.list(manager) as { id: string; status: string }[];
    expect(partial.find(p => p.id === f.project)?.status).toBe("PARTIALLY_RETURNED");
    const last = { requestId: randomUUID(), items: ['Hot Glue Gun', 'Wire Cutter'] };
    await service.returns(manager, f.project, last);
    await service.returns(manager, f.project, last);
    const complete = await service.list(manager) as { id: string; status: string }[];
    expect(complete.find(p => p.id === f.project)?.status).toBe("FULLY_RETURNED");
    const all = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) FROM labassist_student.workshop_handover_items WHERE handover_id=${first.id}::uuid AND returned_at IS NOT NULL`;
    expect(Number(all[0].count)).toBe(3);
    const inbox = await notifications.list(student);
    expect(inbox.filter(x => x.category === 'equipment')).toHaveLength(3);
    const own = await service.list(student) as { id: string }[];
    expect(own.some(x => x.id === f.project)).toBe(true);
    expect((await notifications.list(supervisor)).filter(x => x.category === 'equipment')).toHaveLength(0);
  });
});
