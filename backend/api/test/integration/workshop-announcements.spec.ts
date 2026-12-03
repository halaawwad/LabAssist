import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { attendanceFixture } from "./attendance-fixture";
import { Role } from "../../src/common/security/identity";
import { WorkshopAnnouncementsService } from "../../src/notifications/workshop-announcements";
import { NotificationsService } from "../../src/notifications/notifications.module";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as argon2 from "argon2";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Mailer } from "../../src/mail/services/mailer.service";
import { MailQueue } from "../../src/mail/services/mail-queue.service";

describe("workshop announcements PostgreSQL", () => {
  const db = new PrismaClient();
  const announcements = new WorkshopAnnouncementsService(db as never);
  const notifications = new NotificationsService(db as never);
  afterAll(async () => { await db.$disconnect(); });
  it("sends to eligible recipients only, retains read state and rejects unauthorized or empty sends", async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    const manager = { id: f.manager, role: Role.WORKSHOP_MANAGER } as never;
    const student = { id: f.students[0], role: Role.STUDENT } as never;
    const supervisor = { id: f.supervisor, role: Role.SUPERVISOR } as never;
    const base = { requestId: randomUUID(), termId: f.term, title: "Safety", message: "Wear eye protection", priority: "URGENT" as const };
    await expect(announcements.send(student, { ...base, audience: "STUDENTS" })).rejects.toMatchObject({ status: 403 });
    await expect(announcements.send(manager, { ...base, audience: "STUDENTS" })).rejects.toMatchObject({ status: 400 });
    const table = `announce-${randomUUID()}`;
    await db.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity) VALUES(${table},'RECT',2)`;
    await db.$queryRaw`SELECT labassist_student.assign_workshop_table(${f.manager}::uuid,${f.project}::uuid,${table},-1)`;
    await db.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${f.project}::uuid,${f.foreign}::uuid)`;
    expect((await announcements.groups(manager) as { id: string }[]).map(g => g.id)).toContain(f.project);
    const [all, replay] = await Promise.all([
      announcements.send(manager, { ...base, audience: "STUDENTS_AND_SUPERVISORS" }),
      announcements.send(manager, { ...base, audience: "STUDENTS_AND_SUPERVISORS" }),
    ]);
    expect(all.recipientCount).toBe(3);
    expect(replay).toEqual(all);
    await expect(announcements.send(manager, { ...base, message: "Changed", audience: "STUDENTS_AND_SUPERVISORS" })).rejects.toMatchObject({ status: 409 });
    const inbox = await notifications.list(student);
    const notice = inbox.find(n => n.category === "announcement")!;
    expect(notice).toMatchObject({ title: "Safety", body: "Wear eye protection", priority: "URGENT", readAt: null });
    await notifications.markRead(student, notice.id);
    expect((await notifications.list(student)).find(n => n.id === notice.id)?.readAt).not.toBeNull();
    expect((await notifications.list(supervisor)).some(n => n.id === notice.id)).toBe(true);
    expect((await notifications.list({ id: f.foreign, role: Role.SUPERVISOR } as never)).some(n => n.id === notice.id)).toBe(false);
    const group = await announcements.send(manager, { ...base, requestId: randomUUID(), title: "Group", priority: "IMPORTANT", audience: "GROUP", groupId: f.project });
    expect(group.recipientCount).toBe(2);
    const students = await announcements.send(manager, { ...base, requestId: randomUUID(), title: "Students", priority: "NORMAL", audience: "STUDENTS" });
    expect(students.recipientCount).toBe(2);
    await expect(announcements.send(manager, { ...base, audience: "GROUP" })).rejects.toMatchObject({ status: 400 });
    await db.$queryRaw`SELECT labassist_student.release_workshop_table(${f.manager}::uuid,${f.project}::uuid,0)`;
    await expect(announcements.send(manager, { ...base, requestId: randomUUID(), audience: "GROUP", groupId: f.project })).rejects.toMatchObject({ status: 400 });
    expect((await notifications.list(student)).some(n => n.id === notice.id)).toBe(true);
  }, 60000);
  it("serves authenticated cross-client inbox reads and rejects non-manager sends", async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    const table = `api-${randomUUID()}`;
    await db.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity) VALUES(${table},'RECT',2)`;
    await db.$queryRaw`SELECT labassist_student.assign_workshop_table(${f.manager}::uuid,${f.project}::uuid,${table},-1)`;
    const password = "Acceptance123!", hash = await argon2.hash(password);
    await db.$executeRaw`UPDATE labassist_student.accounts SET password_hash=${hash} WHERE id IN (${f.manager}::uuid,${f.students[0]}::uuid,${f.supervisor}::uuid)`;
    const accounts = await db.$queryRaw<{ id: string; email: string; employee_number: string | null }[]>`SELECT id,email,employee_number FROM labassist_student.accounts WHERE id IN (${f.manager}::uuid,${f.students[0]}::uuid,${f.supervisor}::uuid)`;
    const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue({ send: async () => undefined }).overrideProvider(MailQueue).useValue({}).compile();
    const app = configureApp(module.createNestApplication());
    await app.init();
    try {
      const managerAccount = accounts.find(a => a.id === f.manager)!;
      const studentAccount = accounts.find(a => a.id === f.students[0])!;
      const supervisorAccount = accounts.find(a => a.id === f.supervisor)!;
      const login = async (role: string, identifier: string) => (await request(app.getHttpServer()).post('/v1/auth/login').send({ role, identifier, password }).expect(201)).body.accessToken as string;
      const managerToken = await login('WORKSHOP_MANAGER', managerAccount.employee_number!);
      const studentToken = await login('STUDENT', studentAccount.email);
      const supervisorToken = await login('SUPERVISOR', supervisorAccount.employee_number!);
      await request(app.getHttpServer()).get('/v1/workshop-announcements/request-id').set('Authorization', `Bearer ${studentToken}`).expect(403);
      const requestId = (await request(app.getHttpServer()).get('/v1/workshop-announcements/request-id').set('Authorization', `Bearer ${managerToken}`).expect(200)).body.id;
      const payload = { requestId, termId: f.term, audience: 'GROUP', groupId: f.project, title: 'API notice', message: 'Check', priority: 'IMPORTANT' };
      await request(app.getHttpServer()).post('/v1/workshop-announcements').send(payload).expect(401);
      await request(app.getHttpServer()).post('/v1/workshop-announcements').set('Authorization', `Bearer ${studentToken}`).send(payload).expect(403);
      await request(app.getHttpServer()).post('/v1/workshop-announcements').set('Authorization', `Bearer ${managerToken}`).send(payload).expect(201);
      await request(app.getHttpServer()).post('/v1/workshop-announcements').set('Authorization', `Bearer ${managerToken}`).send(payload).expect(201);
      const web = await request(app.getHttpServer()).get('/v1/notifications').set('Authorization', `Bearer ${studentToken}`).expect(200);
      const notice = web.body.find((item: { title: string }) => item.title === 'API notice');
      expect(web.body.filter((item: { title: string }) => item.title === 'API notice')).toHaveLength(1);
      expect(notice).toMatchObject({ priority: 'IMPORTANT', readAt: null });
      await request(app.getHttpServer()).post(`/v1/notifications/${notice.id}/read`).set('Authorization', `Bearer ${studentToken}`).expect(201);
      const mobile = await request(app.getHttpServer()).get('/v1/notifications').set('Authorization', `Bearer ${studentToken}`).expect(200);
      expect(mobile.body.find((item: { id: string }) => item.id === notice.id).readAt).not.toBeNull();
      const supervisorsBefore = await request(app.getHttpServer()).get('/v1/notifications').set('Authorization', `Bearer ${supervisorToken}`).expect(200);
      expect(supervisorsBefore.body.some((item: { id: string }) => item.id === notice.id)).toBe(false);
      await request(app.getHttpServer()).post('/v1/workshop-announcements').set('Authorization', `Bearer ${managerToken}`).send({ ...payload, requestId: randomUUID(), audience: 'STUDENTS_AND_SUPERVISORS', groupId: undefined, title: 'Supervisor notice' }).expect(201);
      const supervisorsAfter = await request(app.getHttpServer()).get('/v1/notifications').set('Authorization', `Bearer ${supervisorToken}`).expect(200);
      expect(supervisorsAfter.body.some((item: { title: string }) => item.title === 'Supervisor notice')).toBe(true);
    } finally { await app.close(); }
  }, 60000);
});
