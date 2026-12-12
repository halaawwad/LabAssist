import "reflect-metadata";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as argon2 from "argon2";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Database } from "../../src/database/database.service";
import { Mailer } from "../../src/mail/services/mailer.service";

describe("Sprint 8 Learning Hub foundation", () => {
  let app: any, db: Database, term: string, pid: string, otherPid: string, analysisId: string, otherAnalysis: string;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const http = (method: "get" | "post" | "put" | "patch", path: string, who = "a", body?: unknown) => {
    const r = (request(app.getHttpServer()) as any)[method]("/v1" + path);
    if (who) r.set("Authorization", "Bearer " + tokens[who]);
    return body === undefined ? r : r.send(body);
  };
  /** Learning Hub notifications from the shared inbox, newest first. */
  const inbox = async (who: string) =>
    ((await http("get", "/notifications", who).expect(200)).body as any[])
      .filter((n) => n.kind === "LEARNING_HUB")
      .map((n) => ({ id: n.id, kind: n.data.action, workspaceId: n.data.workspaceId, body: n.body, readAt: n.readAt }));
  const login = async (role: string, identifier: string) =>
    (await request(app.getHttpServer()).post("/v1/auth/login").send({ role, identifier, password: "LearningHub123!" }).expect(201)).body.accessToken;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test")) throw Error("Disposable test database required");
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue({ send: async () => {} }).compile();
    app = configureApp(mod.createNestApplication(), { logRequest: () => {} });
    await app.init();
    db = app.get(Database);
    await db.$executeRawUnsafe("TRUNCATE labassist_student.accounts CASCADE");
    const hash = await argon2.hash("LearningHub123!");
    ids.head = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Head','lh.head@najah.edu','ACTIVE',${hash},now()) RETURNING id`)[0].id;
    ids.sup = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,created_by,status,password_hash,activated_at) VALUES('SUPERVISOR','Supervisor','lh.sup@najah.edu','4101',${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
    for (const [name, num] of Object.entries({ a: "20268001", b: "20268002", c: "20268003", d: "20268004", e: "20268005" })) {
      ids[name] = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,university_number,created_by,status,password_hash,activated_at) VALUES('STUDENT',${"Student " + name.toUpperCase()},${"s" + num + "@stu.najah.edu"},${num},${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
      tokens[name] = await login("STUDENT", "s" + num + "@stu.najah.edu");
    }
    tokens.head = await login("DEPARTMENT_HEAD", "lh.head@najah.edu");
    tokens.sup = await login("SUPERVISOR", "4101");
    await db.$transaction(async (tx) => {
      term = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.academic_terms(name,starts_on) VALUES('Learning Hub test',current_date) RETURNING id`)[0].id;
      await tx.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term}::uuid)`;
      for (const s of ["a", "b", "c", "d", "e"]) await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${ids[s]}::uuid,${term}::uuid)`;
      for (const group of [["a", "b", "c"], ["d", "e"]]) {
        const p = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term}::uuid,${"Group " + group[0]},${ids.head}::uuid) RETURNING id`)[0].id;
        await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${p}::uuid,${ids.sup}::uuid)`;
        for (const s of group) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id) VALUES(${p}::uuid,${term}::uuid,${ids[s]}::uuid)`;
        const snapshot = JSON.stringify({ summary: "ESP32 greenhouse monitor", parts: [{ key: "esp32", quantity: 1 }] });
        const a = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.project_ai_analyses(project_id,created_by,title,original_description,original_snapshot,snapshot) VALUES(${p}::uuid,${ids[group[0]]}::uuid,'Greenhouse monitor','ESP32 reads soil moisture and drives a pump relay',${snapshot}::jsonb,${snapshot}::jsonb) RETURNING id`)[0].id;
        if (group[0] === "a") [pid, analysisId] = [p, a];
        else [otherPid, otherAnalysis] = [p, a];
      }
    });
  });
  afterAll(async () => {
    await app?.close();
  });

  it("lets only the Department Head configure regular and summer semester dates", async () => {
    await http("get", "/department/semester-settings", "").expect(401);
    await http("get", "/department/semester-settings", "a").expect(403);
    await http("put", "/department/semester-settings/" + term, "sup", { semesterType: "SUMMER", startsOn: "2027-06-01", endsOn: "2027-08-01" }).expect(403);
    await http("put", "/department/semester-settings/" + term, "head", { semesterType: "WINTER", startsOn: "2027-06-01", endsOn: "2027-08-01" }).expect(400);
    await http("put", "/department/semester-settings/" + term, "head", { semesterType: "SUMMER", startsOn: "2027-08-01", endsOn: "2027-06-01" }).expect(400);
    await http("put", "/department/semester-settings/" + term, "head", { semesterType: "SUMMER", startsOn: "2027-02-30", endsOn: "2027-06-01" }).expect(400);
    await http("put", "/department/semester-settings/00000000-0000-4000-8000-000000000000", "head", { semesterType: "SUMMER", startsOn: "2027-06-01", endsOn: "2027-08-01" }).expect(404);
    expect((await http("put", "/department/semester-settings/" + term, "head", { semesterType: "SUMMER", startsOn: "2027-06-01", endsOn: "2027-08-01" }).expect(200)).body).toMatchObject({ termId: term, semesterType: "SUMMER", startsOn: "2027-06-01", endsOn: "2027-08-01" });
    await http("put", "/department/semester-settings/" + term, "head", { semesterType: "REGULAR", startsOn: "2027-02-01", endsOn: "2027-05-31" }).expect(200);
    const list = (await http("get", "/department/semester-settings", "head").expect(200)).body;
    expect(list.find((t: any) => t.termId === term)).toMatchObject({ semesterType: "REGULAR", startsOn: "2027-02-01", endsOn: "2027-05-31" });
    const home = (await http("get", "/learning-hub", "a").expect(200)).body;
    expect(home.groups[0]).toMatchObject({ projectId: pid, semester: { semesterType: "REGULAR", startsOn: "2027-02-01", endsOn: "2027-05-31" } });
  });

  it("restricts the hub to students of the official group and adopts analyzed projects preserving the core idea", async () => {
    await http("get", "/learning-hub", "").expect(401);
    await http("get", "/learning-hub", "sup").expect(403);
    await http("post", "/learning-hub/workspaces", "a", { projectId: otherPid, title: "Not mine", focus: "HARDWARE" }).expect(404);
    await http("post", "/learning-hub/workspaces", "a", { projectId: pid, title: "Bad", focus: "WEB" }).expect(400);
    await http("post", "/learning-hub/workspaces", "a", { projectId: pid, title: "Foreign", focus: "HARDWARE", analysisId: otherAnalysis }).expect(404);
    const home = (await http("get", "/learning-hub", "a").expect(200)).body;
    expect(home.groups).toHaveLength(1);
    expect(home.groups[0].members.map((m: any) => m.id).sort()).toEqual([ids.a, ids.b, ids.c].sort());
    expect(home.groups[0].analyses.map((a: any) => a.id)).toEqual([analysisId]);
    const created = (await http("post", "/learning-hub/workspaces", "a", { projectId: pid, title: " Greenhouse build ", focus: "HARDWARE_EMBEDDED", analysisId }).expect(201)).body;
    expect(created).toMatchObject({ title: "Greenhouse build", status: "ACTIVE", adopted: true, memberCount: 1, coreIdea: "ESP32 reads soil moisture and drives a pump relay" });
    expect(created.adoption).toMatchObject({ analysisId, title: "Greenhouse monitor", adoptedBy: { id: ids.a } });
    expect(created.sections).toEqual([
      { id: "overview", available: true },
      { id: "weekly-plan", available: true },
      { id: "ai-mentor", available: true },
      { id: "notes", available: true },
      { id: "team", available: true },
    ]);
    await http("patch", "/learning-hub/workspaces/" + created.id, "a", { coreIdea: "Something else" }).expect(409);
    const updated = (await http("patch", "/learning-hub/workspaces/" + created.id, "a", { implementationNotes: "Use a MOSFET instead of the relay" }).expect(200)).body;
    expect(updated).toMatchObject({ coreIdea: created.coreIdea, implementationNotes: "Use a MOSFET instead of the relay" });
    await http("patch", "/learning-hub/workspaces/" + created.id, "a", { title: "Late", expectedUpdatedAt: created.updatedAt }).expect(409);
    await http("post", "/learning-hub/workspaces/" + created.id + "/adopt", "a", { analysisId }).expect(409);
    await expect(db.$executeRaw`UPDATE labassist_student.learning_workspaces SET core_idea='tampered' WHERE id=${created.id}::uuid`).rejects.toThrow();

    // A second, blank workspace in the same group adopts later.
    const blank = (await http("post", "/learning-hub/workspaces", "a", { projectId: pid, title: "Firmware practice", focus: "EMBEDDED", coreIdea: "Learn timers" }).expect(201)).body;
    expect(blank).toMatchObject({ adopted: false, coreIdea: "Learn timers", adoption: null });
    expect((await http("patch", "/learning-hub/workspaces/" + blank.id, "a", { coreIdea: "Learn timers and PWM" }).expect(200)).body.coreIdea).toBe("Learn timers and PWM");
    await http("post", "/learning-hub/workspaces/" + blank.id + "/adopt", "a", { analysisId: otherAnalysis }).expect(404);
    expect((await http("post", "/learning-hub/workspaces/" + blank.id + "/adopt", "a", { analysisId }).expect(201)).body).toMatchObject({ adopted: true, coreIdea: "ESP32 reads soil moisture and drives a pump relay" });
    expect((await http("get", "/learning-hub", "a").expect(200)).body.workspaces).toHaveLength(2);
    await http("get", "/learning-hub/workspaces/" + created.id, "b").expect(404);
    await http("get", "/learning-hub/workspaces/" + created.id, "d").expect(404);
  });

  it("handles invitations, equal permissions, leaving with preserved contributions, and archive/restore", async () => {
    const ws = (await http("get", "/learning-hub", "a").expect(200)).body.workspaces.find((w: any) => w.title === "Greenhouse build");
    const path = "/learning-hub/workspaces/" + ws.id;
    expect((await http("get", path, "a").expect(200)).body.invitable.map((p: any) => p.id).sort()).toEqual([ids.b, ids.c].sort());
    await http("post", path + "/invitations", "a", { accountId: ids.d }).expect(403);
    await http("post", path + "/invitations", "d", { accountId: ids.b }).expect(404);
    await http("post", path + "/invitations", "a", { accountId: ids.a }).expect(400);
    await http("post", path + "/invitations", "a", { accountId: ids.b }).expect(201);
    await http("post", path + "/invitations", "a", { accountId: ids.b }).expect(409);
    await http("post", path + "/invitations", "a", { accountId: ids.c }).expect(201);

    const homeB = (await http("get", "/learning-hub", "b").expect(200)).body;
    expect(homeB.invitations).toHaveLength(1);
    const notesB = await inbox("b");
    expect(notesB[0]).toMatchObject({ kind: "INVITED", workspaceId: ws.id, readAt: null });
    expect(notesB[0].body).toContain("Student A invited you to “Greenhouse build”");
    await http("post", "/learning-hub/invitations/" + homeB.invitations[0].id + "/accept", "c").expect(404);
    expect((await http("post", "/learning-hub/invitations/" + homeB.invitations[0].id + "/accept", "b").expect(201)).body.memberCount).toBe(2);
    await http("post", "/learning-hub/invitations/" + homeB.invitations[0].id + "/accept", "b").expect(404);
    await http("post", "/notifications/" + notesB[0].id + "/read", "b").expect(201);
    await http("post", "/notifications/" + notesB[0].id + "/read", "a").expect(404);
    expect((await inbox("a"))[0]).toMatchObject({ kind: "INVITATION_ACCEPTED" });

    // Equal permissions: the invited member can cancel, invite, edit and archive.
    const pendingC = (await http("get", path, "b").expect(200)).body.pendingInvitations[0];
    expect(pendingC.invitee.id).toBe(ids.c);
    await http("post", path + "/invitations/" + pendingC.id + "/cancel", "b").expect(201);
    expect((await http("get", "/learning-hub", "c").expect(200)).body.invitations).toEqual([]);
    await http("post", path + "/invitations", "b", { accountId: ids.c }).expect(201);
    const invC = (await http("get", "/learning-hub", "c").expect(200)).body.invitations[0];
    await http("post", "/learning-hub/invitations/" + invC.id + "/decline", "c").expect(201);
    expect((await inbox("b"))[0]).toMatchObject({ kind: "INVITATION_DECLINED" });
    await http("patch", path, "b", { implementationNotes: "B: add a flyback diode" }).expect(200);

    // Leaving preserves contributions and history but removes access.
    await http("post", path + "/leave", "b").expect(201);
    await http("get", path, "b").expect(404);
    await http("patch", path, "b", { title: "x" }).expect(404);
    const afterLeave = (await http("get", path, "a").expect(200)).body;
    expect(afterLeave).toMatchObject({ implementationNotes: "B: add a flyback diode", updatedBy: { id: ids.b }, memberCount: 1 });
    expect(afterLeave.formerMembers.map((m: any) => m.id)).toEqual([ids.b]);
    await expect(db.$executeRaw`DELETE FROM labassist_student.learning_workspace_members WHERE workspace_id=${ws.id}::uuid`).rejects.toThrow();
    await http("post", path + "/leave", "a").expect(409);

    // Archive is read-only until restored; restore notifies members.
    await http("post", path + "/invitations", "a", { accountId: ids.b }).expect(201);
    const reinvite = (await http("get", "/learning-hub", "b").expect(200)).body.invitations[0];
    await http("post", path + "/archive", "a").expect(201);
    await http("post", path + "/archive", "a").expect(409);
    await http("patch", path, "a", { title: "Archived edit" }).expect(409);
    await http("post", path + "/invitations", "a", { accountId: ids.c }).expect(409);
    expect((await http("get", "/learning-hub", "b").expect(200)).body.invitations).toEqual([]);
    await http("post", "/learning-hub/invitations/" + reinvite.id + "/accept", "b").expect(409);
    expect((await http("get", path, "a").expect(200)).body).toMatchObject({ status: "ARCHIVED", implementationNotes: "B: add a flyback diode" });
    await http("post", path + "/restore", "a").expect(201);
    expect((await http("post", "/learning-hub/invitations/" + reinvite.id + "/accept", "b").expect(201)).body.members.map((m: any) => m.id).sort()).toEqual([ids.a, ids.b].sort());
    const homeB2 = (await http("get", "/learning-hub", "b").expect(200)).body;
    expect(homeB2.invitations).toEqual([]);
    expect((await inbox("b")).map((n) => n.kind)).toEqual(["INVITED", "INVITATION_DECLINED", "INVITED"]);
    expect((await inbox("c")).map((n) => n.kind)).toEqual(["INVITED", "INVITATION_CANCELLED", "INVITED"]);
    expect((await inbox("a")).map((n) => n.kind)).toEqual(expect.arrayContaining(["MEMBER_LEFT", "INVITATION_ACCEPTED"]));
    await http("post", "/notifications/read-all", "b").expect(201);
    expect((await inbox("b")).every((n) => n.readAt)).toBe(true);
    expect((await http("get", path, "b").expect(200)).body.formerMembers).toEqual([]);
  });

  it("drops access when a student leaves the official graduation group", async () => {
    const ws = (await http("get", "/learning-hub", "b").expect(200)).body.workspaces[0];
    await db.$executeRaw`UPDATE labassist_student.project_students SET left_at=now() WHERE project_id=${pid}::uuid AND student_id=${ids.b}::uuid`;
    await http("get", "/learning-hub/workspaces/" + ws.id, "b").expect(404);
    expect(await inbox("b")).toEqual([]);
    expect((await http("get", "/learning-hub", "b").expect(200)).body).toMatchObject({ groups: [], workspaces: [] });
    await expect(db.$executeRaw`INSERT INTO labassist_student.learning_workspace_invitations(workspace_id,invitee_id,inviter_id) VALUES(${ws.id}::uuid,${ids.d}::uuid,${ids.a}::uuid)`).rejects.toThrow();
    await db.$executeRaw`UPDATE labassist_student.project_students SET left_at=NULL WHERE project_id=${pid}::uuid AND student_id=${ids.b}::uuid`;
  });
});
