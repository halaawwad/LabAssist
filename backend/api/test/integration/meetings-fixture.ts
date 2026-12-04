import { INestApplication } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { Test } from "@nestjs/testing";
import * as argon2 from "argon2";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Mailer } from "../../src/mail/services/mailer.service";
import { MailQueue } from "../../src/mail/services/mail-queue.service";
import { attendanceFixture } from "./attendance-fixture";

const hash = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
async function student(tx: Prisma.TransactionClient, head: string, term: string) {
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO labassist_student.accounts(id,role,full_name,email,university_number,status,password_hash,activated_at,created_by)
    SELECT ${id}::uuid,'STUDENT','Meeting student '||n::text,'s'||n::text||'@stu.najah.edu',n::text,'ACTIVE',${hash},now(),${head}::uuid FROM generate_series(10010000,10099999) n WHERE NOT EXISTS (SELECT 1 FROM labassist_student.accounts WHERE university_number=n::text) LIMIT 1`;
  await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES (${id}::uuid,${term}::uuid)`;
  return id;
}
async function supervisor(tx: Prisma.TransactionClient, head: string, label: string) {
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO labassist_student.accounts(id,role,full_name,email,status,password_hash,activated_at,created_by,employee_number)
    SELECT ${id}::uuid,'SUPERVISOR',${label},${`${label.replace(/\W/g, "").toLowerCase()}-${id.slice(0, 8)}@najah.edu`},'ACTIVE',${hash},now(),${head}::uuid,n::text FROM generate_series(1000,9999) n WHERE NOT EXISTS (SELECT 1 FROM labassist_student.accounts WHERE employee_number=n::text) LIMIT 1`;
  return id;
}

/** One project with three students and two supervisors, plus an unrelated project. Dedicated _test database only. */
export async function meetingFixture(db: PrismaClient) {
  return db.$transaction(async (tx) => {
    const f = await attendanceFixture(tx);
    const third = await student(tx, f.head, f.term);
    const supervisorB = await supervisor(tx, f.head, "Supervisor B");
    await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES (${f.project}::uuid,${supervisorB}::uuid)`;
    for (const s of [third]) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id,supervisor_id) VALUES (${f.project}::uuid,${f.term}::uuid,${s}::uuid,${supervisorB}::uuid)`;
    const otherProject = randomUUID(), outsider = await student(tx, f.head, f.term), outsiderPeer = await student(tx, f.head, f.term);
    await tx.$executeRaw`INSERT INTO labassist_student.projects(id,term_id,name,formed_by) VALUES (${otherProject}::uuid,${f.term}::uuid,'Other meeting project',${f.head}::uuid)`;
    await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES (${otherProject}::uuid,${f.foreign}::uuid)`;
    for (const s of [outsider, outsiderPeer]) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id,supervisor_id) VALUES (${otherProject}::uuid,${f.term}::uuid,${s}::uuid,${f.foreign}::uuid)`;
    return { ...f, students: [...f.students, third], supervisorA: f.supervisor, supervisorB, otherProject, outsider };
  }, { timeout: 30000 });
}

export async function meetingApp(db: PrismaClient, accounts: string[]) {
  const password = "Acceptance123!", passwordHash = await argon2.hash(password);
  await db.$executeRaw`UPDATE labassist_student.accounts SET password_hash=${passwordHash} WHERE id=ANY(${accounts}::uuid[])`;
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue({ send: async () => undefined }).overrideProvider(MailQueue).useValue({}).compile();
  const app: INestApplication = configureApp(mod.createNestApplication());
  await app.init();
  const rows = await db.$queryRaw<{ id: string; email: string; role: string; employee_number: string | null }[]>`SELECT id,email,role,employee_number FROM labassist_student.accounts WHERE id=ANY(${accounts}::uuid[])`;
  const tokens = new Map<string, string>();
  const token = async (id: string) => {
    if (!tokens.has(id)) {
      const row = rows.find((r) => r.id === id)!;
      const res = await request(app.getHttpServer()).post("/v1/auth/login").send({ role: row.role, identifier: ["SUPERVISOR", "WORKSHOP_MANAGER"].includes(row.role) ? row.employee_number : row.email, password }).expect(201);
      tokens.set(id, res.body.accessToken);
    }
    return tokens.get(id)!;
  };
  const as = (id: string) => {
    const call = (method: "get" | "post" | "patch" | "delete", path: string, body?: object) => {
      const response = async () => {
        const t = await token(id);
        const r = request(app.getHttpServer())[method](`/v1${path}`).set("Authorization", `Bearer ${t}`);
        return body ? await r.send(body) : await r;
      };
      return {
        response,
        expect: async (status: number) => {
          const r = await response();
          if (r.status !== status) throw new Error(`${method.toUpperCase()} ${path}: expected ${status}, got ${r.status} ${JSON.stringify(r.body)}`);
          return r;
        },
      };
    };
    return { get: (p: string) => call("get", p), post: (p: string, b: object = {}) => call("post", p, b), patch: (p: string, b: object) => call("patch", p, b), delete: (p: string) => call("delete", p) };
  };
  return { app, as, token };
}

/** Future instants on a fixed minute grid, offset by hours from now (rounded to the next hour). */
export function slot(hoursFromNow: number, minutes = 60) {
  const base = new Date(Math.ceil(Date.now() / 3600000) * 3600000 + hoursFromNow * 3600000);
  return { startsAt: base.toISOString(), endsAt: new Date(base.getTime() + minutes * 60000).toISOString() };
}
