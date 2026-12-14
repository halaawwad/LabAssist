import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { overlap, freshQuery } from "../helpers/concurrent";
import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import * as argon2 from "argon2";
import request from "supertest";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Database } from "../../src/database/database.service";
import type { ProjectGroupRecord } from "../../../../shared/contracts/project-work";
import { Mailer } from "../../src/mail/services/mailer.service";
import { MailQueue } from "../../src/mail/services/mail-queue.service";

describe("Sprint 2A project workspace", () => {
  let app: INestApplication;
  let projectId: string;
  let teammateId: string;
  let outsiderId: string;
  let termId: string;
  let spareId: string;
  const groupPath = "/v1/department/project-groups";
  const tokens: Record<string, string> = {};
  const password = "WorkspaceTest123!";
  const call = (method: "get" | "post" | "patch", path: string, user?: string) => {
    const req = request(app.getHttpServer())[method]("/v1/projects" + path);
    return user ? req.set("Authorization", "Bearer " + tokens[user]) : req;
  };

  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test"))
      throw Error("Dedicated test database required");
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useValue({ send: async () => undefined })
      .overrideProvider(MailQueue)
      .useValue({ enqueue: async () => undefined })
      .compile();
    app = configureApp(module.createNestApplication());
    await app.init();
    const db = app.get(Database);
    await db.$executeRawUnsafe("TRUNCATE labassist_student.accounts CASCADE");
    const hash = await argon2.hash(password);
    const createAccount = async (
      role: string,
      name: string,
      email: string,
      creator: string | null,
      university: string | null = null,
      employee: string | null = null,
    ) => {
      const [row] = await db.$queryRaw<{ id: string }[]>`
        INSERT INTO labassist_student.accounts
          (role, full_name, email, university_number, employee_number, created_by,
           status, password_hash, activated_at)
        VALUES (${role}, ${name}, ${email}, ${university}, ${employee}, ${creator}::uuid,
          'ACTIVE', ${hash}, now())
        RETURNING id
      `;
      return row.id;
    };
    const head = await createAccount("DEPARTMENT_HEAD", "Head", "head@najah.edu", null);
    const advisor = await createAccount(
      "SUPERVISOR",
      "Advisor",
      "advisor@najah.edu",
      head,
      null,
      "3010",
    );
    const otherAdvisor = await createAccount(
      "SUPERVISOR",
      "Other advisor",
      "other-advisor@najah.edu",
      head,
      null,
      "3011",
    );
    const accounts = new Map<string, string>();
    for (const [name, number] of Object.entries({
      member: "20263001",
      teammate: "20263002",
      outsider: "20263003",
      other: "20263004",
      spare: "20263005",
    })) {
      const email = "s" + number + "@stu.najah.edu";
      accounts.set(name, await createAccount("STUDENT", name, email, head, number));
      const res = await request(app.getHttpServer())
        .post("/v1/auth/login")
        .send({ role: "STUDENT", identifier: email, password })
        .expect(201);
      tokens[name] = res.body.accessToken;
    }
    const supervisor = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .send({ role: "SUPERVISOR", identifier: "3010", password })
      .expect(201);
    tokens.advisor = supervisor.body.accessToken;
    teammateId = accounts.get("teammate")!;
    outsiderId = accounts.get("outsider")!;

    spareId = accounts.get("spare")!;
    const headSession = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .send({ role: "DEPARTMENT_HEAD", identifier: "head@najah.edu", password })
      .expect(201);
    tokens.head = headSession.body.accessToken;

    const [term] = await db.$queryRaw<{ id: string }[]>`
      INSERT INTO labassist_student.academic_terms(name, starts_on)
      VALUES ('Workspace term', (now() AT TIME ZONE 'Asia/Hebron')::date) RETURNING id
    `;
    termId = term.id;
    await db.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES (${termId}::uuid)`;
    const makeTeam = async (
      title: string,
      projectNumber: string,
      studentIds: string[],
      supervisorId = advisor,
    ) => {
      const response = await request(app.getHttpServer())
        .post(groupPath)
        .set("Authorization", "Bearer " + tokens.head)
        .send({
          title,
          projectNumber,
          studentIds,
          termId,
          supervisorIds: [supervisorId],
          confirmedTransfer: false,
        })
        .expect(201);
      return response.body.id as string;
    };
    projectId = await makeTeam("Shared project", "P-1", [accounts.get("member")!, teammateId]);
    await makeTeam("Other project", "P-2", [outsiderId, accounts.get("other")!], otherAdvisor);
  });
  afterAll(async () => {
    if (app) await app.close();
  });

  it("saves both analysis formats while retaining original snapshots and replaced history", async () => {
    const path = `/${projectId}/analyses`;
    const legacy = { parts: [{ key: "fan", quantity: 1, extra: "keep" }], missing: [], summary: "legacy", extension: { preserved: true } };
    const first = await call("post", path, "member").send({ description: "Original idea", snapshot: legacy }).expect(201);
    const edited = { ...legacy, parts: [{ ...legacy.parts[0], quantity: 3 }] };
    await call("patch", `${path}/${first.body.id}`, "member").send({ description: "Original idea", snapshot: edited }).expect(200);
    await call("patch", `${path}/${first.body.id}`, "outsider").send({ description: "Original idea", snapshot: legacy }).expect(404);
    expect((await call("get", path, "member").expect(200)).body[0].snapshot).toEqual(edited);
    const current = { result: { parts: [], missing: [], summary: "current", extension: "keep" }, data: {}, estimates: {}, metadata: "keep" };
    const second = await call("post", path, "member").send({ description: "New idea", snapshot: current }).expect(201);
    expect(second.body.id).not.toBe(first.body.id);
    const rows = await app.get(Database).$queryRaw<any[]>`SELECT id,active,original_snapshot,snapshot FROM labassist_student.project_ai_analyses WHERE project_id=${projectId}::uuid ORDER BY created_at`;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: first.body.id, active: false, original_snapshot: legacy, snapshot: edited });
    expect(rows[1]).toMatchObject({ id: second.body.id, active: true, original_snapshot: current, snapshot: current });
  });

  it("manages semester membership without deleting accounts or historical enrollment", async () => {
    const route=groupPath+'/terms/'+termId+'/people/'+spareId;
    const head=()=>({Authorization:'Bearer '+tokens.head});
    await request(app.getHttpServer()).post(route).expect(401);
    await request(app.getHttpServer()).post(route).set('Authorization','Bearer '+tokens.member).expect(403);
    await request(app.getHttpServer()).post(route).set(head()).expect(201);
    await request(app.getHttpServer()).post(route).set(head()).expect(201);
    const db=app.get(Database);
    const enrollment=await db.$queryRawUnsafe('SELECT student_id FROM labassist_student.student_enrollments WHERE student_id=$1::uuid AND term_id=$2::uuid',spareId,termId);
    expect(enrollment).toHaveLength(1);
    await request(app.getHttpServer()).delete(route).set(head()).expect(200);
    await request(app.getHttpServer()).delete(route).set(head()).expect(200);
    const roster=await request(app.getHttpServer()).get(groupPath).set(head()).expect(200);
    expect(roster.body.roster).toContainEqual(expect.objectContaining({termId,accountId:spareId,leftAt:expect.any(String)}));
    expect(roster.body.terms).toContainEqual(expect.objectContaining({id:termId,readOnly:false}));
    await request(app.getHttpServer()).post(route).set(head()).expect(201);
    await request(app.getHttpServer()).delete(groupPath+'/terms/'+termId+'/people/'+teammateId).set(head()).expect(409);
    await request(app.getHttpServer()).post(groupPath+'/terms/'+termId+'/people/'+randomUUID()).set(head()).expect(400);
    await request(app.getHttpServer()).delete(groupPath+'/terms/'+termId+'/people/'+randomUUID()).set(head()).expect(404);
    await db.$executeRawUnsafe('UPDATE labassist_student.academic_terms SET starts_on=current_date-60,ends_on=current_date-1 WHERE id=$1::uuid',termId);
    try {
      await request(app.getHttpServer()).post(route).set(head()).expect(400);
      await request(app.getHttpServer()).delete(route).set(head()).expect(400);
    } finally {
      await db.$executeRawUnsafe('UPDATE labassist_student.academic_terms SET starts_on=current_date,ends_on=NULL WHERE id=$1::uuid',termId);
    }
  });

  it("lets a former student reopen their own historical project read-only", async () => {
    const db = app.get(Database);
    await db.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=current_date-90,ends_on=current_date-30 WHERE id=${termId}::uuid`;
    try {
      const assigned=await call("get","/supervised","advisor").expect(200);
      expect(assigned.body.map((p:{id:string})=>p.id)).toContain(projectId);
      expect(assigned.body).toHaveLength(1);
      expect(assigned.body[0].readOnly).toBe(true);
      expect(assigned.body[0].term.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const historical=await call("get","/mine","member").expect(200);
      expect(historical.body).toMatchObject({id:projectId,readOnly:true});
      await call("get","/"+projectId,"outsider").expect(404);
      await call("get","/supervised","member").expect(403);
    } finally {
      await db.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=(now() AT TIME ZONE 'Asia/Hebron')::date,ends_on=NULL WHERE id=${termId}::uuid`;
    }
  });

  it("returns the same workspace to teammates and the assigned supervisor, and hides it from another team", async () => {
    await call("get", "/mine").expect(401);
    const mine = await call("get", "/mine", "member").expect(200);
    expect(mine.body).toMatchObject({ id: projectId, tasks: [], issues: [] });
    expect(mine.body.students.map(({ name }: { name: string }) => name)).toEqual([
      "member",
      "teammate",
    ]);
    expect(mine.body.supervisors).toEqual([
      { id: expect.any(String), name: "Advisor", employeeNumber: "3010", universityNumber: null },
    ]);
    for (const user of ["teammate", "advisor"]) {
      const response = await call("get", "/" + projectId, user).expect(200);
      expect(response.body).toEqual(mine.body);
    }
    await call("get", "/" + projectId, "outsider").expect(404);
    const supervised = await call("get", "/supervised", "advisor").expect(200);
    expect(supervised.body).toEqual([mine.body]);
    await call("get", "/supervised", "member").expect(403);
  });

  it("rejects cross-team edits and preserves one of two simultaneous detail edits", async () => {
    const { body } = await call("get", "/mine", "member").expect(200);
    const path = "/" + projectId;
    const details = {
      expectedUpdatedAt: body.updatedAt,
      name: "Updated",
      subtitle: "",
      abstract: "Abstract",
    };
    await call("patch", path, "outsider").send(details).expect(404);
    await call("patch", path, "advisor").send(details).expect(403);
    const replies = await Promise.all(
      ["member", "teammate"].map((user) =>
        call("patch", path, user).send({ ...details, name: user + " edit" }),
      ),
    );
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    const refreshed = await call("get", "/mine", "teammate").expect(200);
    expect(refreshed.body.name).toBe(replies[0].status === 200 ? "member edit" : "teammate edit");
  });

  it("lets the assignee alone update status and rejects stale task revisions", async () => {
    const path = "/" + projectId + "/tasks";
    const task = {
      assignedTo: teammateId,
      title: "Prototype",
      description: "",
      dueOn: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    };
    await call("post", path, "member")
      .send({ ...task, assignedTo: outsiderId })
      .expect(400);
    const created = await call("post", path, "member").send(task).expect(201);
    const resource = path + "/" + created.body.id;
    const update = { status: "DONE", expectedRevision: 0, needsHelp: false };
    await call("patch", resource, "member").send(update).expect(403);
    const replies = await overlap(
      "SELECT id FROM labassist_student.project_tasks WHERE id=$1 FOR UPDATE",
      [created.body.id],
      () =>
        [1, 2].map(() =>
          call("patch", resource, "teammate")
            .send(update)
            .then((r) => r),
        ),
    );
    const persisted = await freshQuery(
      "SELECT status,revision,(SELECT count(*)::int FROM labassist_student.project_work_events e WHERE e.task_id=t.id AND event_key='UPDATED') AS changes FROM labassist_student.project_tasks t WHERE id=$1",
      [created.body.id],
    );
    expect(persisted).toEqual([{ status: "DONE", revision: 1, changes: 1 }]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    const workspace = await call("get", "/mine", "member").expect(200);
    expect(workspace.body.tasks).toEqual([
      expect.objectContaining({ status: "DONE", revision: 1 }),
    ]);
  });

  it("lets a teammate resolve a shared issue and rejects stale or cross-team writes", async () => {
    const path = "/" + projectId + "/issues";
    const issue = { title: "Calibration", description: "Review results", priority: "HIGH" };
    const created = await call("post", path, "member").send(issue).expect(201);
    const resource = path + "/" + created.body.id;
    const resolved = {
      ...issue,
      expectedRevision: 0,
      status: "RESOLVED",
      resolution: "Recalibrated",
    };
    await call("patch", resource, "outsider").send(resolved).expect(404);
    await call("patch", resource, "teammate")
      .send({ ...resolved, resolution: " " })
      .expect(400);
    const replies = await overlap(
      "SELECT id FROM labassist_student.project_issues WHERE id=$1 FOR UPDATE",
      [created.body.id],
      () =>
        ["member", "teammate"].map((user) =>
          call("patch", resource, user)
            .send(resolved)
            .then((r) => r),
        ),
    );
    const persisted = await freshQuery(
      "SELECT status,revision,resolution,(SELECT count(*)::int FROM labassist_student.project_work_events e WHERE e.issue_id=i.id AND event_key='UPDATED') AS changes FROM labassist_student.project_issues i WHERE id=$1",
      [created.body.id],
    );
    expect(persisted).toEqual([
      { status: "RESOLVED", revision: 1, resolution: "Recalibrated", changes: 1 },
    ]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    const workspace = await call("get", "/mine", "member").expect(200);
    expect(workspace.body.issues).toEqual([
      expect.objectContaining({ status: "RESOLVED", resolution: "Recalibrated", revision: 1 }),
    ]);
  });

  it("serializes concurrent group changes and preserves a student's earlier membership on rejoining", async () => {
    const getGroups = () =>
      request(app.getHttpServer())
        .get(groupPath)
        .set("Authorization", "Bearer " + tokens.head);
    await request(app.getHttpServer())
      .get(groupPath)
      .set("Authorization", "Bearer " + tokens.member)
      .expect(403);
    const initial = await getGroups().expect(200);
    expect(initial.body.openTerms).toContainEqual({ id: termId, name: "Workspace term" });
    const group = initial.body.groups.find((item: { id: string }) => item.id === projectId);
    const { title, projectNumber, supervisorIds, updatedAt: expectedUpdatedAt } = group;
    const base = {
      title,
      projectNumber,
      supervisorIds,
      termId,
      expectedUpdatedAt,
      confirmedTransfer: false,
    };
    const patch = (studentIds: string[], revision = expectedUpdatedAt) =>
      request(app.getHttpServer())
        .patch(groupPath + "/" + projectId)
        .set("Authorization", "Bearer " + tokens.head)
        .send({ ...base, expectedUpdatedAt: revision, studentIds });
    const next = group.studentIds.map((id: string) => (id === teammateId ? spareId : id));
    const replies = await Promise.all([patch(next), patch(next)]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    await call("get", "/mine", "teammate").expect(404);
    await call("get", "/mine", "spare").expect(200);
    const refreshed = await getGroups().expect(200);
    const current = refreshed.body.groups.find((item: { id: string }) => item.id === projectId);
    await patch(group.studentIds, current.updatedAt).expect(200);
    const timeline = await app.get(Database).$queryRaw<{ left_at: Date | null }[]>`
      SELECT left_at FROM labassist_student.project_students
      WHERE project_id = ${projectId}::uuid AND student_id = ${teammateId}::uuid ORDER BY joined_at
    `;
    expect(timeline).toEqual([{ left_at: expect.any(Date) }, { left_at: null }]);
  });

  it("requires transfer confirmation and updates both teams atomically", async () => {
    const db = app.get(Database);
    const groups = async () => {
      const result = await request(app.getHttpServer())
        .get(groupPath)
        .set("Authorization", "Bearer " + tokens.head)
        .expect(200);
      return result.body.groups as ProjectGroupRecord[];
    };
    const update = (group: ProjectGroupRecord, studentIds: string[], confirmedTransfer = false) =>
      request(app.getHttpServer())
        .patch(groupPath + "/" + group.id)
        .set("Authorization", "Bearer " + tokens.head)
        .send({
          title: group.title,
          projectNumber: group.projectNumber,
          termId: group.termId,
          supervisorIds: group.supervisorIds,
          studentIds,
          expectedUpdatedAt: group.updatedAt,
          confirmedTransfer,
        });

    const before = await groups();
    const source = before.find((group) => group.id === projectId)!;
    const target = before.find((group) => group.projectNumber === "P-2")!;
    await update(source, [...source.studentIds, spareId]).expect(200);
    const nextMembers = [...target.studentIds, spareId];
    await update(target, nextMembers).expect(409);
    const beforeMove = (await groups()).find((group) => group.id === source.id)!;
    expect(beforeMove.studentIds).toContain(spareId);
    await update(target, nextMembers, true).expect(200);
    const after = await groups();
    expect(after.find((group) => group.id === source.id)?.studentIds).toEqual(source.studentIds);
    expect(after.find((group) => group.id === source.id)?.updatedAt).not.toBe(beforeMove.updatedAt);
    const workspace = await call("get", "/mine", "spare").expect(200);
    expect(workspace.body.id).toBe(target.id);
    const memberships = await db.$queryRaw<{ project_id: string }[]>`
      SELECT project_id FROM labassist_student.project_students
      WHERE student_id = ${spareId}::uuid AND left_at IS NULL
    `;
    expect(memberships).toEqual([{ project_id: target.id }]);
  });
  it("validates group identity, term window, account roles and stale revisions without partial writes", async () => {
    const get = async () =>
      (
        await request(app.getHttpServer())
          .get(groupPath)
          .set("Authorization", "Bearer " + tokens.head)
          .expect(200)
      ).body;
    const initial = await get(),
      current = initial.groups.find((g: ProjectGroupRecord) => g.id === projectId);
    const input = {
      title: current.title,
      projectNumber: current.projectNumber,
      termId,
      studentIds: current.studentIds,
      supervisorIds: current.supervisorIds,
      confirmedTransfer: false,
      expectedUpdatedAt: current.updatedAt,
    };
    const create = ({ expectedUpdatedAt: _revision, ...body }: any) =>
      request(app.getHttpServer())
        .post(groupPath)
        .set("Authorization", "Bearer " + tokens.head)
        .send(body);
    const update = (body: any, id = projectId) =>
      request(app.getHttpServer())
        .patch(groupPath + "/" + id)
        .set("Authorization", "Bearer " + tokens.head)
        .send(body);
    await create({
      ...input,
      projectNumber: "Invalid members",
      studentIds: [current.studentIds[0]],
    }).expect(400);
    await create({
      ...input,
      projectNumber: "Duplicate members",
      studentIds: [current.studentIds[0], current.studentIds[0]],
    }).expect(400);
    await create({
      ...input,
      projectNumber: "Wrong roles",
      supervisorIds: [current.studentIds[0]],
    }).expect(400);
    await create({
      ...input,
      projectNumber: "Missing term",
      termId: "11111111-1111-4111-8111-111111111111",
    }).expect(400);
    await update({ ...input, expectedUpdatedAt: "2000-01-01T00:00:00.000Z" }).expect(409);
    await update(input, "11111111-1111-4111-8111-111111111111").expect(409);
    await create({ ...input, confirmedTransfer: true }).expect(409);
    const db = app.get(Database);
    const [available] = await db.$queryRaw<{ id: string }[]>`
      INSERT INTO labassist_student.accounts(role, full_name, email, university_number, status, password_hash, activated_at, created_by)
      SELECT 'STUDENT', 'Window test student', 's20263999@stu.najah.edu', '20263999', 'ACTIVE', password_hash, now(), created_by
      FROM labassist_student.accounts WHERE id=${input.studentIds[0]}::uuid RETURNING id
    `;
    await db.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=(now() AT TIME ZONE 'Asia/Hebron')::date-15 WHERE id=${termId}::uuid`;

    try {
      await update({ ...input, studentIds: [...input.studentIds, available.id] }).expect(200);
      const changed = (await get()).groups.find((g: ProjectGroupRecord) => g.id === projectId);
      expect(changed.studentIds).toContain(available.id);
      await update({ ...input, expectedUpdatedAt: changed.updatedAt }).expect(200);
      const restored = (await get()).groups.find((g: ProjectGroupRecord) => g.id === projectId);
      expect(restored.studentIds).toEqual(input.studentIds);
      await db.$executeRaw`UPDATE labassist_student.academic_terms SET ends_on=(now() AT TIME ZONE 'Asia/Hebron')::date-1 WHERE id=${termId}::uuid`;
      await update({ ...input, studentIds: [...input.studentIds, available.id], expectedUpdatedAt: restored.updatedAt }).expect(400);
      expect((await get()).groups.find((g: ProjectGroupRecord) => g.id === projectId).studentIds).toEqual(input.studentIds);
    } finally {
      await db.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=(now() AT TIME ZONE 'Asia/Hebron')::date, ends_on=NULL WHERE id=${termId}::uuid`;
    }
    const after = await get();
    expect(after.groups.find((g: ProjectGroupRecord) => g.id === projectId).studentIds).toEqual(input.studentIds);
    expect(after.groups.filter((g: ProjectGroupRecord) => g.id !== projectId)).toEqual(
      initial.groups.filter((g: ProjectGroupRecord) => g.id !== projectId),
    );
    await call("get", "/supervised", "member").expect(403);
    const assigned = await call("get", "/supervised", "advisor").expect(200);
    expect(assigned.body.some((p: any) => p.id === projectId)).toBe(true);
  });
  it("keeps older active terms and development demo terms open for assignments", async () => {
    const db = app.get(Database);
    await db.$executeRaw`UPDATE labassist_student.academic_terms
      SET starts_on=(now() AT TIME ZONE 'Asia/Hebron')::date-60, is_demo=true
      WHERE id=${termId}::uuid`;
    try {
      const result = await request(app.getHttpServer())
        .get(groupPath)
        .set("Authorization", "Bearer " + tokens.head)
        .expect(200);
      expect(result.body.openTerms).toContainEqual({ id: termId, name: "Workspace term" });
      expect(result.body.groups.some((g: ProjectGroupRecord) => g.termId === termId)).toBe(true);
      // Exercise the DB trigger after day 14, retaining the existing membership.
      await db.$executeRaw`UPDATE labassist_student.project_students
        SET joined_at=joined_at + interval '1 microsecond'
        WHERE project_id=${projectId}::uuid AND left_at IS NULL`;
    } finally {
      await db.$executeRaw`UPDATE labassist_student.academic_terms
        SET starts_on=(now() AT TIME ZONE 'Asia/Hebron')::date, is_demo=false
        WHERE id=${termId}::uuid`;
    }
  });
  it("previews and atomically imports original Excel rows with activation accounts and safe duplicate handling", async () => {
    const db = app.get(Database);
    const path = groupPath + "/import";
    const headers = [
      "Project Number",
      "Project Name",
      "Supervisor Number",
      "Supervisor Name",
      "Supervisor Email",
      "Student Number",
      "Student Name",
      "Student Email",
    ];
    const payload = {
      termId,
      confirm: false,
      transfers: false,
      keepExisting: [],
      mapping: Object.fromEntries(headers.map((h, i) => [h, i])),
      workbook: {
        headers,
        rows: [
          {
            number: 2,
            formula: false,
            values: [
              "IMPORT-1",
              "Imported project",
              "3990",
              "Import advisor",
              "import-advisor@najah.edu",
              "20269901",
              "Import student A",
              "s20269901@stu.najah.edu",
            ],
          },
          {
            number: 3,
            formula: false,
            values: [
              "IMPORT-1",
              "Imported project",
              "3990",
              "Import advisor",
              "import-advisor@najah.edu",
              "20269902",
              "Import student B",
              "s20269902@stu.najah.edu",
            ],
          },
        ],
      },
    };
    const send = (data: any, user = "head") =>
      request(app.getHttpServer())
        .post(path)
        .set("Authorization", "Bearer " + tokens[user])
        .send(data);
    await send(payload, "member").expect(403);
    const preview = await send(payload).expect(201);
    expect(preview.body.errors).toEqual([]);
    expect(preview.body.summary.accountsCreated).toBe(3);
    expect(
      await db.$queryRaw`SELECT id FROM labassist_student.accounts WHERE university_number='20269901'`,
    ).toEqual([]);
    const saved = await send({ ...payload, confirm: true }).expect(201);
    expect(saved.body.errors).toEqual([]);
    const people = await db.$queryRaw<
      any[]
    >`SELECT id,status FROM labassist_student.accounts WHERE university_number IN ('20269901','20269902')`;
    expect(people).toHaveLength(2);
    expect(people.every((p) => p.status === "PENDING_ACTIVATION")).toBe(true);
    expect(
      await db.$queryRaw`SELECT id FROM labassist_student.projects WHERE project_number='IMPORT-1' AND term_id=${termId}::uuid`,
    ).toHaveLength(1);
    const repeated = await send({ ...payload, confirm: true }).expect(201);
    expect(repeated.body.errors).toEqual([]);
    expect(repeated.body.summary.accountsCreated).toBe(0);
    const bad = JSON.parse(JSON.stringify(payload));
    bad.confirm = true;
    bad.workbook.rows[0].values = [
      "IMPORT-BAD",
      "Rollback project",
      "3991",
      "Second advisor",
      "second-import@najah.edu",
      "20269903",
      "New student",
      "s20269903@stu.najah.edu",
    ];
    bad.workbook.rows[1].values[0] = "IMPORT-BAD";
    bad.workbook.rows[1].formula = true;
    const rejected = await send(bad).expect(201);
    expect(rejected.body.rows.some((r: any) => r.errors.length)).toBe(true);
    expect(
      await db.$queryRaw`SELECT id FROM labassist_student.accounts WHERE university_number='20269903'`,
    ).toEqual([]);
    await send({
      ...payload,
      workbook: { headers, rows: [{ number: 2, formula: false, values: [123] }] },
    }).expect(400);
  });
  it("allows the unchanged PR71 historical supervisor backfill without reopening expired memberships", async () => {
    const pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    await pg.query("BEGIN");
    try {
      await pg.query(
        "UPDATE labassist_student.academic_terms SET starts_on=current_date-60, ends_on=current_date-1 WHERE id=$1",
        [termId],
      );
      const fixture = readFileSync(join(__dirname, "../fixtures/individual-supervision-pr71.sql"),"utf8").replace(/^\uFEFF/, "");
      const installed = await pg.query("SELECT 1 FROM information_schema.columns WHERE table_schema='labassist_student' AND table_name='project_students' AND column_name='supervisor_id'");
      // Main already owns this migration. Exercise its original backfill without recreating published DDL.
      await pg.query(installed.rowCount ? fixture.match(/UPDATE labassist_student\.project_students[\s\S]*?;/)![0] : fixture);
      const rows = await pg.query(
        "SELECT supervisor_id FROM labassist_student.project_students WHERE left_at IS NULL AND supervisor_id IS NOT NULL",
      );
      expect(rows.rowCount).toBeGreaterThan(0);
      // Replacing the guard again is also safe after individual supervision is installed.
      await pg.query(
        readFileSync(
          join(
            __dirname,
            "../../prisma/migrations/20261201000550_active_term_membership_window/migration.sql",
          ),
          "utf8",
        ),
      );
      await expect(
        pg.query(
          "UPDATE labassist_student.project_students SET left_at=clock_timestamp() WHERE project_id=$1 AND left_at IS NULL",
          [projectId],
        ),
      ).rejects.toThrow("active term");
    } finally {
      await pg.query("ROLLBACK");
      await pg.end();
    }
  });
  it("does not transfer a student out of a completed group or commit an invalid team size", async () => {
    const db = app.get(Database),
      before = (
        await request(app.getHttpServer())
          .get(groupPath)
          .set("Authorization", "Bearer " + tokens.head)
          .expect(200)
      ).body.groups;
    const target = before.find((g: ProjectGroupRecord) => g.id === projectId),
      source = before.find((g: ProjectGroupRecord) => g.id !== projectId);
    const body = {
      title: target.title,
      projectNumber: target.projectNumber,
      termId,
      studentIds: [...target.studentIds, source.studentIds[0]],
      supervisorIds: target.supervisorIds,
      expectedUpdatedAt: target.updatedAt,
      confirmedTransfer: true,
    };
    await db.$executeRaw`UPDATE labassist_student.projects SET status='COMPLETED' WHERE id=${source.id}::uuid`;
    try {
      await request(app.getHttpServer())
        .patch(groupPath + "/" + target.id)
        .set("Authorization", "Bearer " + tokens.head)
        .send(body)
        .expect(400);
    } finally {
      await db.$executeRaw`UPDATE labassist_student.projects SET status='DRAFT' WHERE id=${source.id}::uuid`;
    }
    const after = (
      await request(app.getHttpServer())
        .get(groupPath)
        .set("Authorization", "Bearer " + tokens.head)
        .expect(200)
    ).body.groups;
    expect(after.find((g: ProjectGroupRecord) => g.id === target.id).studentIds).toEqual(
      target.studentIds,
    );
    expect(after.find((g: ProjectGroupRecord) => g.id === source.id).studentIds).toEqual(
      source.studentIds,
    );
  });
  it("persists different individual supervisors inside one imported group when PR71 schema is installed", async () => {
    const pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    const exists = await pg.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema='labassist_student' AND table_name='project_students' AND column_name='supervisor_id'",
    );
    const installed = !exists.rowCount;
    try {
      if (installed)
        await pg.query(
          readFileSync(
            join(__dirname, "../fixtures/individual-supervision-pr71.sql"),
            "utf8",
          ).replace(/^\uFEFF/, ""),
        );
      const headers = [
        "Project Number",
        "Project Name",
        "Supervisor Number",
        "Supervisor Name",
        "Supervisor Email",
        "Student Number",
        "Student Name",
        "Student Email",
      ];
      const payload = {
        termId,
        confirm: true,
        transfers: false,
        keepExisting: [],
        mapping: Object.fromEntries(headers.map((h, i) => [h, i])),
        workbook: {
          headers,
          rows: [
            {
              number: 2,
              formula: false,
              values: [
                "MULTI-IMPORT",
                "Multi advisor project",
                "3985",
                "Advisor A",
                "advisor-a@najah.edu",
                "20268701",
                "Student A",
                "s20268701@stu.najah.edu",
              ],
            },
            {
              number: 3,
              formula: false,
              values: [
                "MULTI-IMPORT",
                "Multi advisor project",
                "3986",
                "Advisor B",
                "advisor-b@najah.edu",
                "20268702",
                "Student B",
                "s20268702@stu.najah.edu",
              ],
            },
          ],
        },
      };
      const saved = await request(app.getHttpServer())
        .post(groupPath + "/import")
        .set("Authorization", "Bearer " + tokens.head)
        .send(payload)
        .expect(201);
      expect(saved.body.errors).toEqual([]);
      expect(saved.body.rows.every((row: any) => !row.errors.length)).toBe(true);
      const rows = await pg.query(`SELECT student.university_number, supervisor.employee_number
        FROM labassist_student.project_students m JOIN labassist_student.projects p ON p.id=m.project_id
        JOIN labassist_student.accounts student ON student.id=m.student_id JOIN labassist_student.accounts supervisor ON supervisor.id=m.supervisor_id
        WHERE p.project_number='MULTI-IMPORT' AND m.left_at IS NULL ORDER BY student.university_number`);
      expect(rows.rows).toEqual([
        { university_number: "20268701", employee_number: "3985" },
        { university_number: "20268702", employee_number: "3986" },
      ]);
    } finally {
      if (installed)
        await pg.query(`DROP TRIGGER individual_project_supervisor_guard ON labassist_student.project_supervisors;
        DROP TRIGGER individual_project_supervisor_check ON labassist_student.project_students;
        DROP FUNCTION labassist_student.guard_individual_project_supervisor();
        DROP FUNCTION labassist_student.check_individual_project_supervisor();
        ALTER TABLE labassist_student.project_students DROP COLUMN supervisor_id;`);
      await pg.end();
    }
  });

  it("persists department messages with private two-way access and idempotent retries", async () => {
    const db = app.get(Database);
    const [head] = await db.$queryRaw<
      { id: string }[]
    >`SELECT id FROM labassist_student.accounts WHERE role='DEPARTMENT_HEAD'`;
    const [advisor] = await db.$queryRaw<
      { id: string }[]
    >`SELECT id FROM labassist_student.accounts WHERE employee_number='3010'`;
    const key = randomUUID(),
      payload = { body: "Department message", requestKey: key };
    const send = (who: string, peer: string, body: any = payload) =>
      request(app.getHttpServer())
        .post("/v1/staff-messages/" + peer)
        .set("Authorization", "Bearer " + tokens[who])
        .send(body);
    const read = (who: string, peer: string) =>
      request(app.getHttpServer())
        .get("/v1/staff-messages/" + peer)
        .set("Authorization", "Bearer " + tokens[who]);
    const first = (await send("head", advisor.id).expect(201)).body;
    expect((await send("head", advisor.id).expect(201)).body.id).toBe(first.id);
    await send("advisor", head.id, { body: "Staff reply", requestKey: randomUUID() }).expect(201);
    const messages = (await read("head", advisor.id).expect(200)).body;
    expect(messages.map((m: any) => m.body)).toEqual(["Department message", "Staff reply"]);
    expect((await read("advisor", head.id).expect(200)).body.map((m: any) => m.id)).toEqual(
      messages.map((m: any) => m.id),
    );
    await read("member", advisor.id).expect(403);
    await send("head", advisor.id, { ...payload, body: "Different retry payload" }).expect(400);
  });
  it("returns real persisted task activity and protects linked accounts from deletion", async () => {
    const data = (await call("get", "/mine", "member").expect(200)).body;
    expect(data.activity.length).toBeGreaterThan(0);
    expect(
      data.activity.every(
        (event: any) => typeof event.id === "string" && event.actorId && event.createdAt,
      ),
    ).toBe(true);
    const db = app.get(Database);
    const [linked] = await db.$queryRaw<
      { id: string }[]
    >`SELECT student_id AS id FROM labassist_student.project_students WHERE project_id=${projectId}::uuid AND left_at IS NULL LIMIT 1`;
    await request(app.getHttpServer())
      .delete("/v1/accounts/" + linked.id)
      .set("Authorization", "Bearer " + tokens.head)
      .expect(409);
    await request(app.getHttpServer())
      .delete("/v1/accounts/" + randomUUID())
      .set("Authorization", "Bearer " + tokens.member)
      .expect(403);
    const [head] = await db.$queryRaw<
      { id: string }[]
    >`SELECT id FROM labassist_student.accounts WHERE role='DEPARTMENT_HEAD'`;
    const [unused] = await db.$queryRaw<
      { id: string }[]
    >`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,created_by) VALUES('SUPERVISOR','Unused','unused-delete@najah.edu','3977',${head.id}::uuid) RETURNING id`;
    await request(app.getHttpServer())
      .delete("/v1/accounts/" + unused.id)
      .set("Authorization", "Bearer " + tokens.head)
      .expect(200);
    await request(app.getHttpServer())
      .delete("/v1/accounts/" + unused.id)
      .set("Authorization", "Bearer " + tokens.head)
      .expect(404);
  });
  it("rejects past or impossible task deadlines without persisting a task", async () => {
    const path = "/" + projectId + "/tasks";
    const db = app.get(Database);
    const [{ today, yesterday, tomorrow }] = await db.$queryRaw<{ today: string; yesterday: string; tomorrow: string }[]>`
      SELECT ((now() AT TIME ZONE 'Asia/Hebron')::date)::text AS today,
             ((now() AT TIME ZONE 'Asia/Hebron')::date - 1)::text AS yesterday,
             ((now() AT TIME ZONE 'Asia/Hebron')::date + 1)::text AS tomorrow
    `;
    const task = { assignedTo: teammateId, title: "Deadline validation", description: "" };
      for (const dueOn of ["2004-01-05", yesterday, "2026-02-30"]) {
        await call("post", path, "member").send({ ...task, dueOn }).expect(400);
      }
      const [count] = await db.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int n FROM labassist_student.project_tasks
        WHERE project_id=${projectId}::uuid AND title='Deadline validation'
      `;
      expect(count.n).toBe(0);
      for (const dueOn of [today, tomorrow, null]) {
        const response = await call("post", path, "member").send({ ...task, dueOn }).expect(201);
        expect(response.body.id).toBeTruthy();
      }
  });

});
