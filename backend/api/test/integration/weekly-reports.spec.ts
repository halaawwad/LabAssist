import { randomUUID } from "node:crypto";
import "reflect-metadata";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as argon2 from "argon2";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Database } from "../../src/database/database.service";
import { Mailer } from "../../src/mail/services/mailer.service";
const content = {
  work: "Built the prototype",
  progress: 25,
  progressNote: "Basic wiring",
  tasks: "Sensor wiring",
  hasDelays: false,
  delayReason: "",
  delayAction: "",
  problems: "",
  plan: "Test sensors",
};
describe("Sprint 3A weekly drafts", () => {
  let app: any, db: Database, pid: string, period: string, document: string;
  const ids: Record<string, string> = {},
    tokens: Record<string, string> = {};
  const endpoint = () => "/v1/projects/" + pid + "/weekly-reports";
  const call = (method: "get" | "post" | "patch", suffix = "", who = "a", body?: any) => {
    const r = (request(app.getHttpServer()) as any)[method](endpoint() + suffix);
    if (who) r.set("Authorization", "Bearer " + tokens[who]);
    return body === undefined ? r : r.send(body);
  };
  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test")) throw Error("Disposable database required");
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useValue({ send: async () => {} })
      .compile();
    app = configureApp(mod.createNestApplication());
    await app.init();
    db = app.get(Database);
    await db.$executeRawUnsafe("TRUNCATE labassist_student.accounts CASCADE");
    const hash = await argon2.hash("WeeklyTest123!");
    ids.head = (
      await db.$queryRaw<
        any[]
      >`INSERT INTO labassist_student.accounts(role,full_name,email,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Head','weekly.head@najah.edu','ACTIVE',${hash},now()) RETURNING id`
    )[0].id;
    for (const [key, role, number] of [
      ["sup", "SUPERVISOR", "3020"],
      ["a", "STUDENT", "20265001"],
      ["b", "STUDENT", "20265002"],
      ["c", "STUDENT", "20265003"],
      ["d", "STUDENT", "20265004"],
    ]) {
      const email = role === "STUDENT" ? "s" + number + "@stu.najah.edu" : "weekly.sup@najah.edu";
      ids[key] = (
        await db.$queryRaw<
          any[]
        >`INSERT INTO labassist_student.accounts(role,full_name,email,university_number,employee_number,created_by,status,password_hash,activated_at) VALUES(${role},${key},${email},${role === "STUDENT" ? number : null},${role === "SUPERVISOR" ? number : null},${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`
      )[0].id;
      tokens[key] = (
        await request(app.getHttpServer())
          .post("/v1/auth/login")
          .send({
            role,
            identifier: role === "STUDENT" ? email : number,
            password: "WeeklyTest123!",
          })
          .expect(201)
      ).body.accessToken;
    }
    await db.$transaction(async (tx) => {
      const term = (
        await tx.$queryRaw<
          any[]
        >`INSERT INTO labassist_student.academic_terms(name,starts_on) VALUES('Weekly test',current_date) RETURNING id`
      )[0].id;
      await tx.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term}::uuid)`;
      for (const key of ["a", "b", "c", "d"])
        await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${ids[key]}::uuid,${term}::uuid)`;
      for (const pair of [
        ["a", "b"],
        ["c", "d"],
      ]) {
        const p = (
          await tx.$queryRaw<
            any[]
          >`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term}::uuid,'Weekly project',${ids.head}::uuid) RETURNING id`
        )[0].id;
        await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${p}::uuid,${ids.sup}::uuid)`;
        for (const key of pair)
          await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id) VALUES(${p}::uuid,${term}::uuid,${ids[key]}::uuid)`;
        if (pair[0] === "a") pid = p;
      }
      period = (
        await tx.$queryRaw<
          any[]
        >`INSERT INTO labassist_student.reporting_periods(term_id,week_number,week_start,opens_at,due_at,late_until) VALUES(${term}::uuid,1,date_trunc('week',current_date)::date,now()-interval '1 day',now()+interval '1 day',now()+interval '2 days') RETURNING id`
      )[0].id;
    });
  });
  afterAll(async () => {
    await app?.close();
  });
  it("creates one shared draft for the team period without overwriting it on retry", async () => {
    const created = await call("post", "", "a", { periodId: period, content }).expect(201);
    document = created.body.id;
    expect(created.body.draft).toEqual(content);
    const retry = await call("post", "", "b", {
      periodId: period,
      content: { ...content, work: "Different" },
    }).expect(201);
    expect(retry.body.id).toBe(document);
    expect(retry.body.draft.work).toBe(content.work);
  });
  it("keeps drafts private and requires real sessions", async () => {
    await call("get", "", "").expect(401);
    await call("get", "", "c").expect(404);
    const teacher = await call("get", "", "sup").expect(200);
    expect(teacher.body.documents).toEqual([]);
    await call("post", "", "sup", { periodId: period, content }).expect(403);
  });
  it("updates a draft with a revision and refuses stale edits without losing the latest version", async () => {
    const initial = (await call("get", "/" + document).expect(200)).body;
    const saved = await call("patch", "/" + document, "b", {
      expectedRevision: initial.revision,
      content: { ...content, progress: 50 },
    }).expect(200);
    expect(saved.body.revision).toBeGreaterThan(initial.revision);
    expect(saved.body.draft.progress).toBe(50);
    await call("patch", "/" + document, "a", {
      expectedRevision: initial.revision,
      content: { ...content, work: "Stale" },
    }).expect(409);
    expect((await call("get", "/" + document).expect(200)).body.draft.progress).toBe(50);
    const versions = await db.$queryRaw<
      any[]
    >`SELECT content FROM labassist_student.report_versions WHERE document_id=${document}::uuid ORDER BY version_number`;
    expect(versions[0].content).toEqual(content);
    expect(versions.length).toBeGreaterThan(1);
  });
  it("rejects invalid content, actor spoofing and unrelated reporting periods", async () => {
    await call("post", "", "a", {
      periodId: period,
      content: { ...content, progress: 101 },
    }).expect(400);
    await call("post", "", "a", { periodId: period, content, actorId: ids.c }).expect(400);
    await call("post", "", "a", {
      periodId: "00000000-0000-4000-8000-000000000000",
      content,
    }).expect(404);
  });
  it("keeps earlier snapshots immutable and reviews only the current submission", async () => {
    const first = (await call("get", "/" + document).expect(200)).body;
    const body = {
      expectedRevision: first.revision,
      requestKey: randomUUID(),
      note: "Ready for review",
    };
    const submitted = (await call("post", "/" + document + "/submissions", "a", body).expect(201))
      .body;
    expect(
      (await call("post", "/" + document + "/submissions", "a", body).expect(201)).body.id,
    ).toBe(submitted.id);
    await call("post", "/" + document + "/submissions", "a", {
      ...body,
      note: "Changed retry",
    }).expect(409);
    await call("patch", "/" + document, "a", { expectedRevision: first.revision, content }).expect(
      409,
    );
    const opened = (
      await call("get", "/" + document + "/submissions/" + submitted.id, "sup").expect(200)
    ).body;
    expect(opened.content.progress).toBe(50);
    expect(opened.firstViewedAt).toBeTruthy();
    expect((await call("get", "/" + document, "sup").expect(200)).body.draft).toBeNull();
    const revision = (await call("get", "/" + document).expect(200)).body.revision;
    await call("post", "/" + document + "/submissions/" + submitted.id + "/revise", "b", {
      expectedRevision: revision,
      withdraw: false,
    }).expect(201);
    const reopened = (await call("get", "/" + document).expect(200)).body;
    const saved = (
      await call("patch", "/" + document, "b", {
        expectedRevision: reopened.revision,
        content: { ...content, progress: 75 },
      }).expect(200)
    ).body;
    const next = (
      await call("post", "/" + document + "/submissions", "b", {
        expectedRevision: saved.revision,
        requestKey: randomUUID(),
        note: "",
      }).expect(201)
    ).body;
    const review = {
      requestKey: randomUUID(),
      body: "Review of the current snapshot",
      decision: "NEEDS_CHANGES",
    };
    await call(
      "post",
      "/" + document + "/submissions/" + submitted.id + "/feedback",
      "sup",
      review,
    ).expect(409);
    const feedback = (
      await call(
        "post",
        "/" + document + "/submissions/" + next.id + "/feedback",
        "sup",
        review,
      ).expect(201)
    ).body;
    expect(
      (
        await call(
          "post",
          "/" + document + "/submissions/" + next.id + "/feedback",
          "sup",
          review,
        ).expect(201)
      ).body.id,
    ).toBe(feedback.id);
    const old = (
      await call("get", "/" + document + "/submissions/" + submitted.id, "sup").expect(200)
    ).body;
    expect(old.content.progress).toBe(50);
    expect(old.feedback).toEqual([]);
    const current = (
      await call("get", "/" + document + "/submissions/" + next.id, "sup").expect(200)
    ).body;
    expect(current.content.progress).toBe(75);
    expect(current.feedback[0].body).toBe(review.body);
    await call("get", "/" + document + "/submissions/" + next.id, "c").expect(404);
    await call(
      "post",
      "/" + document + "/submissions/" + next.id + "/feedback",
      "a",
      review,
    ).expect(403);
  });
  async function freshDraft(week: number, due = "1 hour", late = "2 hours") {
    const [row] = await db.$queryRaw<
      { id: string }[]
    >`INSERT INTO labassist_student.reporting_periods(term_id,week_number,week_start,opens_at,due_at,late_until) SELECT term_id,${week}::int,week_start+(${week}::int-1)*7,now()-interval '1 day',now()+${due}::interval,now()+${late}::interval FROM labassist_student.reporting_periods WHERE id=${period}::uuid RETURNING id`;
    return {
      periodId: row.id,
      document: (await call("post", "", "a", { periodId: row.id, content }).expect(201)).body,
    };
  }
  it("records lateness and prevents withdrawal after the supervisor opens the submission", async () => {
    const { document: d } = await freshDraft(2, "-1 hour", "1 hour");
    const submitted = (
      await call("post", "/" + d.id + "/submissions", "a", {
        expectedRevision: d.revision,
        requestKey: randomUUID(),
        note: "",
      }).expect(201)
    ).body;
    const opened = (
      await call("get", "/" + d.id + "/submissions/" + submitted.id, "sup").expect(200)
    ).body;
    expect(opened.isLate).toBe(true);
    const current = (await call("get", "/" + d.id).expect(200)).body;
    await call("post", "/" + d.id + "/submissions/" + submitted.id + "/revise", "a", {
      expectedRevision: current.revision,
      withdraw: true,
    }).expect(409);
  });
  it("withdraws only unseen submissions and retains the original audit row", async () => {
    const { document: d } = await freshDraft(3);
    const submitted = (
      await call("post", "/" + d.id + "/submissions", "a", {
        expectedRevision: d.revision,
        requestKey: randomUUID(),
        note: "",
      }).expect(201)
    ).body;
    const current = (await call("get", "/" + d.id).expect(200)).body;
    await call("post", "/" + d.id + "/submissions/" + submitted.id + "/revise", "b", {
      expectedRevision: current.revision,
      withdraw: true,
    }).expect(201);
    const [row] = await db.$queryRaw<
      { state: string }[]
    >`SELECT state FROM labassist_student.report_submissions WHERE id=${submitted.id}::uuid`;
    expect(row.state).toBe("WITHDRAWN");
    await call("get", "/" + d.id, "sup").expect(404);
    await call("get", "/" + d.id + "/submissions/" + submitted.id, "a").expect(404);
  });
  it("closed windows reject submission without locking or changing the draft", async () => {
    const { document: d } = await freshDraft(4, "-2 hours", "-1 hour");
    await call("post", "/" + d.id + "/submissions", "a", {
      expectedRevision: d.revision,
      requestKey: randomUUID(),
      note: "",
    }).expect(400);
    const current = (await call("get", "/" + d.id).expect(200)).body;
    expect(current.state).toBe("DRAFT");
    expect(current.draft).toEqual(content);
    expect(current.submissions).toEqual([]);
  });
  it("concurrent teammates share one draft and cannot double-submit the same revision", async () => {
    const { periodId, document: d } = await freshDraft(5);
    const drafts = await Promise.all(
      ["a", "b"].map((who) => call("post", "", who, { periodId, content }).expect(201)),
    );
    expect(new Set(drafts.map((r) => r.body.id))).toEqual(new Set([d.id]));
    const responses = await Promise.all(
      ["a", "b"].map((who) =>
        call("post", "/" + d.id + "/submissions", who, {
          expectedRevision: d.revision,
          requestKey: randomUUID(),
          note: "",
        }),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const rows = await db.$queryRaw<
      { id: string }[]
    >`SELECT id FROM labassist_student.report_submissions WHERE document_id=${d.id}::uuid`;
    expect(rows).toHaveLength(1);
  });
  it("saves an editable copy without replacing the published snapshot, then atomically resubmits", async () => {
    const { document: d } = await freshDraft(6);
    const original = (
      await call("post", `/${d.id}/submissions`, "a", {
        expectedRevision: d.revision,
        requestKey: randomUUID(),
        note: "Original",
      }).expect(201)
    ).body;
    const published = (await call("get", `/${d.id}`).expect(200)).body;
    const baseRevision = published.revision;
    const copy = { ...content, work: "Edited work pending confirmation" };
    const saved = (
      await call("patch", `/${d.id}`, "a", {
        expectedRevision: baseRevision,
        editableDraft: true,
        expectedEditableRevision: 0,
        content: copy,
      }).expect(200)
    ).body;
    expect(saved.state).toBe("SUBMITTED");
    expect(saved.editableDraft.content.work).toBe(copy.work);
    expect(
      (await call("get", `/${d.id}/submissions/${original.id}`, "a").expect(200)).body.content.work,
    ).toBe(content.work);
    await call("patch", `/${d.id}`, "b", {
      expectedRevision: baseRevision,
      editableDraft: true,
      expectedEditableRevision: 0,
      content: { ...copy, work: "Stale overwrite" },
    }).expect(409);
    const payload = {
      expectedRevision: baseRevision,
      useEditableDraft: true,
      expectedEditableRevision: saved.editableDraft.revision,
      requestKey: randomUUID(),
      note: "Confirmed edit",
    };
    const submission = (await call("post", `/${d.id}/submissions`, "a", payload).expect(201)).body;
    expect((await call("post", `/${d.id}/submissions`, "a", payload).expect(201)).body.id).toBe(
      submission.id,
    );
    expect(
      (await call("get", `/${d.id}/submissions/${submission.id}`, "a").expect(200)).body.content
        .work,
    ).toBe(copy.work);
    const old = (await call("get", `/${d.id}/submissions/${original.id}`, "a").expect(200)).body;
    expect(old.state).toBe("SUPERSEDED");
    expect(old.content.work).toBe(content.work);
  });
  it("keeps uploaded report files team-private until submitted and validates attachment references", async () => {
    const file = randomUUID(),
      path = `/v1/projects/${pid}/report-files`;
    const payload = {
      id: file,
      name: "notes.txt",
      base64: Buffer.from("Private team notes").toString("base64"),
    };
    const upload = (who: string, body: any = payload) =>
      request(app.getHttpServer())
        .post(path)
        .set("Authorization", "Bearer " + tokens[who])
        .send(body);
    await upload("c").expect(404);
    await upload("sup").expect(404);
    await upload("a").expect(201);
    await upload("a").expect(201);
    await upload("a", {
      ...payload,
      base64: Buffer.from("Different file").toString("base64"),
    }).expect(409);
    const download = (who: string) =>
      request(app.getHttpServer())
        .get(path + "/" + file)
        .set("Authorization", "Bearer " + tokens[who]);
    expect((await download("b").expect(200)).body.base64).toBe(payload.base64);
    await download("c").expect(404);
    await download("sup").expect(404);
    const { document: d } = await freshDraft(7);
    await call("patch", `/${d.id}`, "a", {
      expectedRevision: d.revision,
      content: { ...content, attachments: [{ file_id: randomUUID() }] },
    }).expect(404);
    const saved = (
      await call("patch", `/${d.id}`, "a", {
        expectedRevision: d.revision,
        content: { ...content, attachments: [{ file_id: file }] },
      }).expect(200)
    ).body;
    await call("post", `/${d.id}/submissions`, "a", {
      expectedRevision: saved.revision,
      requestKey: randomUUID(),
      note: "With notes",
    }).expect(201);
    await download("sup").expect(200);
  });
  it('keeps completed and past-semester reports readable but rejects new feedback and draft changes', async () => {
    const {document:d}=await freshDraft(8);
    const submission=(await call('post','/'+d.id+'/submissions','a',{expectedRevision:d.revision,requestKey:randomUUID(),note:'Archive check'}).expect(201)).body;
    const [term]=await db.$queryRaw<{id:string}[]>`SELECT term_id AS id FROM labassist_student.projects WHERE id=${pid}::uuid`;
    for(const ended of [false,true]) {
      if(ended) await db.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=current_date-90,ends_on=current_date-1 WHERE id=${term.id}::uuid`;
      else await db.$executeRaw`UPDATE labassist_student.projects SET status='COMPLETED' WHERE id=${pid}::uuid`;
      try {
        await call('get','/'+d.id,'sup').expect(200);
        await call('get','/'+d.id+'/submissions/'+submission.id,'sup').expect(200);
        await call('post','/'+d.id+'/submissions/'+submission.id+'/feedback','sup',{requestKey:randomUUID(),body:'Must not save',decision:'REVIEWED'}).expect(409);
        await call('patch','/'+d.id,'a',{expectedRevision:d.revision,content}).expect(409);
      } finally {
        await db.$executeRaw`UPDATE labassist_student.projects SET status='IN_PROGRESS' WHERE id=${pid}::uuid`;
        await db.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=current_date,ends_on=NULL WHERE id=${term.id}::uuid`;
      }
    }
    const [count]=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM labassist_student.report_feedback WHERE submission_id=${submission.id}::uuid`;
    expect(count.n).toBe(0);
  });
});
