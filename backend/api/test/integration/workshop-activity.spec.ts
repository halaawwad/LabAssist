import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { attendanceFixture } from "./attendance-fixture";
import { WorkshopActivityService } from "../../src/notifications/workshop-activity";
import { NotificationsService } from "../../src/notifications/notifications.module";
import { Role } from "../../src/common/security/identity";
const db = new PrismaClient();
afterAll(() => db.$disconnect());
it("persists supervisor-only workshop observations with idempotency, isolation, read receipts and no fabricated recipients", async () => {
  if (!process.env.DATABASE_URL?.includes("_test")) throw Error("Isolated DB required");
  const f = await db.$transaction((tx) => attendanceFixture(tx), { timeout: 30000 });
  const service = new WorkshopActivityService(db as never),
    notifications = new NotificationsService(db as never);
  const actor = (id: string, role: Role) => ({ id, role }) as never,
    manager = actor(f.manager, Role.WORKSHOP_MANAGER),
    student = actor(f.students[0], Role.STUDENT),
    supervisor = actor(f.supervisor, Role.SUPERVISOR),
    foreign = actor(f.foreign, Role.SUPERVISOR);
  const input = {
    requestId: randomUUID(),
    projectId: f.project,
    type: "positive" as const,
    note: "Independent isolated test: the team returned the equipment carefully.",
  };
  await expect(service.groups(student)).rejects.toMatchObject({ status: 403 });
  await expect(service.observations(supervisor)).rejects.toMatchObject({ status: 403 });
  await expect(service.notices(student)).rejects.toMatchObject({ status: 403 });
  await expect(service.send(student, input)).rejects.toMatchObject({ status: 403 });
  expect(
    ((await service.groups(manager)) as any[]).find((g) => g.id === f.project).supervisors,
  ).toEqual([{ id: f.supervisor, name: "supervisor" }]);
  await expect(service.send(manager, { ...input, note: "  " })).rejects.toMatchObject({
    status: 400,
  });
  await expect(service.send(manager, { ...input, projectId: randomUUID() })).rejects.toMatchObject({
    status: 400,
  });
  const [first, second] = await Promise.all([
    service.send(manager, input),
    service.send(manager, input),
  ]);
  expect(second).toEqual(first);
  await expect(service.send(manager, { ...input, note: "Changed text" })).rejects.toMatchObject({
    status: 409,
  });
  const rows = (await service.observations(manager)) as any[];
  expect(rows.find((r) => r.id === first.id)).toMatchObject({
    note: input.note,
    type: "positive",
    projectId: f.project,
    supervisors: [{ id: f.supervisor, readAt: null }],
  });
  const inbox = await notifications.list(supervisor),
    notice = inbox.find((n) => n.body === input.note)!;
  expect(notice).toMatchObject({ kind: "WORKSHOP_UPDATE", category: "positive", readAt: null });
  expect((await notifications.list(student)).some((n) => n.body === input.note)).toBe(false);
  expect((await notifications.list(foreign)).some((n) => n.body === input.note)).toBe(false);
  await expect(notifications.markRead(foreign, notice.id)).rejects.toMatchObject({ status: 404 });
  await notifications.markRead(supervisor, notice.id);
  expect(
    ((await service.observations(manager)) as any[]).find((r) => r.id === first.id).supervisors[0]
      .readAt,
  ).not.toBeNull();
  expect(((await service.notices(manager)) as any[]).some((r) => r.id === first.id)).toBe(false);
  await db.$executeRaw`UPDATE labassist_student.accounts SET status='DISABLED' WHERE id=${f.supervisor}::uuid`;
  await expect(service.send(manager, { ...input, requestId: randomUUID() })).rejects.toMatchObject({
    status: 400,
  });
}, 30000);
