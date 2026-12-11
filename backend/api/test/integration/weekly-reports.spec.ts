import { zipSync, strToU8 } from "fflate";
import { overlap } from "../helpers/concurrent";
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
  it("starts the project at week one and hides future and pre-project empty periods", async () => {
    const hidden = await db.$queryRaw<
      { id: string }[]
    >`INSERT INTO labassist_student.reporting_periods(term_id,week_number,week_start,opens_at,due_at,late_until)
      SELECT term_id,500,week_start+7,now()+interval '7 days',now()+interval '8 days',now()+interval '9 days' FROM labassist_student.reporting_periods WHERE id=${period}::uuid RETURNING id`;
    try {
      await db.$executeRaw`UPDATE labassist_student.projects SET weekly_reports_start_on=(now() AT TIME ZONE 'Asia/Hebron')::date WHERE id=${pid}::uuid`;
      const list = await call("get").expect(200);
      expect(list.body.periods).toHaveLength(1);
      expect(list.body.periods[0]).toMatchObject({ id: period, weekNumber: 1 });
      expect(list.body.documents).toEqual([]);
    } finally {
      await db.$executeRaw`DELETE FROM labassist_student.reporting_periods WHERE id=${hidden[0]!.id}::uuid`;
      await db.$executeRaw`UPDATE labassist_student.projects SET weekly_reports_start_on=NULL WHERE id=${pid}::uuid`;
    }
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
  it("keeps completed and past-semester reports readable but rejects new feedback and draft changes", async () => {
    const { document: d } = await freshDraft(8);
    const submission = (
      await call("post", "/" + d.id + "/submissions", "a", {
        expectedRevision: d.revision,
        requestKey: randomUUID(),
        note: "Archive check",
      }).expect(201)
    ).body;
    const [term] = await db.$queryRaw<
      { id: string }[]
    >`SELECT term_id AS id FROM labassist_student.projects WHERE id=${pid}::uuid`;
    for (const ended of [false, true]) {
      if (ended)
        await db.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=current_date-90,ends_on=current_date-1 WHERE id=${term.id}::uuid`;
      else
        await db.$executeRaw`UPDATE labassist_student.projects SET status='COMPLETED' WHERE id=${pid}::uuid`;
      try {
        await call("get", "/" + d.id, "sup").expect(200);
        await call("get", "/" + d.id + "/submissions/" + submission.id, "sup").expect(200);
        await call("post", "/" + d.id + "/submissions/" + submission.id + "/feedback", "sup", {
          requestKey: randomUUID(),
          body: "Must not save",
          decision: "REVIEWED",
        }).expect(409);
        await call("patch", "/" + d.id, "a", { expectedRevision: d.revision, content }).expect(409);
      } finally {
        await db.$executeRaw`UPDATE labassist_student.projects SET status='IN_PROGRESS' WHERE id=${pid}::uuid`;
        await db.$executeRaw`UPDATE labassist_student.academic_terms SET starts_on=current_date,ends_on=NULL WHERE id=${term.id}::uuid`;
      }
    }
    const [count] = await db.$queryRaw<
      { n: number }[]
    >`SELECT count(*)::int n FROM labassist_student.report_feedback WHERE submission_id=${submission.id}::uuid`;
    expect(count.n).toBe(0);
  });
  it("only the department head can provision accounts or add/remove project members and supervisors",async()=>{
    for(const who of ["a","sup"]) {
      for(const [method,path] of [["post","/v1/department/project-groups"],["patch","/v1/department/project-groups/"+pid],["delete","/v1/department/project-groups/terms/"+pid+"/people/"+ids.b],["post","/v1/accounts"],["delete","/v1/accounts/"+ids.b]]) {
        await (request(app.getHttpServer()) as any)[method](path).set("Authorization","Bearer "+tokens[who]).send({}).expect(403);
      }
    }
  });
  describe.each(["FINAL", "PRESENTATION"])("Connected %s workspace", (kind) => {
    let sharedAsset: string | undefined;
    const baseData = () =>
      kind === "FINAL"
        ? {
            meta: { title: "CropBot" },
            sections: [{ id: "abstract", blocks: [{ kind: "paragraph", text: "Team abstract" }] }],
          }
        : { title: "CropBot", slides: [{ id: "slide-1", objects: [] }] };
    const data = () => ({
      ...baseData(),
      ...(sharedAsset
        ? { media: "labassist-report-asset:v1:" + JSON.stringify([sharedAsset]) }
        : {}),
    });
    const base = () => `/v1/projects/${pid}/report-workspaces/${kind}`;
    const api = (method: string, suffix = "", who = "a", body?: any) => {
      if (
        body?.content &&
        sharedAsset &&
        body.assetIds === undefined &&
        JSON.stringify(body.content).includes(sharedAsset)
      )
        body = { ...body, assetIds: [sharedAsset] };
      const r = (request(app.getHttpServer()) as any)[method](base() + suffix);
      if (who) r.set("Authorization", "Bearer " + tokens[who]);
      return body === undefined ? r : r.send(body);
    };
    let saved: any, submitted: any;
    it("requires authentication, valid kind and membership", async () => {
      await api("get", "", "").expect(401);
      await api("get", "", "c").expect(404);
      await request(app.getHttpServer())
        .get(`/v1/projects/${pid}/report-workspaces/WEEKLY`)
        .set("Authorization", "Bearer " + tokens.a)
        .expect(400);
      await api("put", "", "sup", { expectedRevision: -1, content: data() }).expect(403);
      await api("put", "/window", "a", { expectedRevision: -1, isOpen: true }).expect(403);
    });
    it("opens the supervisor window and atomically creates one shared team draft", async () => {
      sharedAsset = randomUUID();
      await request(app.getHttpServer())
        .post(`/v1/projects/${pid}/report-files`)
        .set("Authorization", "Bearer " + tokens.a)
        .send({
          id: sharedAsset,
          name: "report-asset-" + sharedAsset + ".txt",
          base64: Buffer.from("data:image/png;base64,iVBORw0KGgo=").toString("base64"),
        })
        .expect(201);
      await request(app.getHttpServer())
        .get(`/v1/projects/${pid}/report-files/${sharedAsset}`)
        .set("Authorization", "Bearer " + tokens.sup)
        .expect(404);

      await api("get", "/window", "sup")
        .expect(200)
        .then((r: any) => expect(r.body).toMatchObject({ revision: -1, isOpen: false }));
      await api("put", "/window", "sup", { expectedRevision: -1, isOpen: true }).expect(200);
      const results = await Promise.all(
        ["a", "b"].map((who) => api("put", "", who, { expectedRevision: -1, content: data() })),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      saved = results.find((r) => r.status === 200)!.body;
      const other = (await api("get", "", "b").expect(200)).body;
      expect(other.content).toEqual(data());
      expect(other.id).toBe(saved.id);
      await api("get", "", "sup")
        .expect(200)
        .then((r: any) => expect(r.body?.content).toBeFalsy());
    });
    it("rejects malformed and stale updates without losing the shared draft", async () => {
      await api("put", "", "a", {
        expectedRevision: saved.revision,
        content: data(),
        assetIds: [],
      }).expect(400);
      const absent = randomUUID();
      await api("put", "", "a", {
        expectedRevision: saved.revision,
        content: { ...data(), media: "labassist-report-asset:v1:" + JSON.stringify([absent]) },
        assetIds: [absent],
      }).expect(404);
      await api("put", "", "a", {
        expectedRevision: saved.revision,
        content: { ...data(), media: "labassist-report-asset:v1:invalid" },
        assetIds: [],
      }).expect(400);
      await api("put", "", "a", {
        expectedRevision: saved.revision,
        content: data(),
        assetIds: [sharedAsset!, randomUUID()],
      }).expect(400);

      await api("put", "", "a", {
        expectedRevision: saved.revision,
        content: { invalid: true },
      }).expect(400);
      const updated = await api("put", "", "b", {
        expectedRevision: saved.revision,
        content: data(),
      }).expect(200);
      await api("put", "", "a", { expectedRevision: saved.revision, content: data() }).expect(409);
      saved = updated.body;
      expect((await api("get").expect(200)).body.revision).toBe(saved.revision);
    });
    it("overlapping Noor and Hala edits have one winner, preserve its content and history, then allow an explicit fresh-revision reconciliation", async () => {
      const before = (await api("get").expect(200)).body;
      const versionCount = (await api("get", "/versions").expect(200)).body.items.length;
      const named = (name: string) => kind === "FINAL" ? { ...data(), meta: { ...baseData().meta, title: name } } : { ...data(), title: name };
      const replies = await overlap(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))", [pid],
        () => ["a", "b"].map(async (who, index) => await api("put", "", who, { expectedRevision: before.revision, content: named(index === 0 ? "Noor simultaneous" : "Hala simultaneous") })),
      );
      expect(replies.map((r: any) => r.status).sort()).toEqual([200, 409]);
      const winner = replies.find((r: any) => r.status === 200) as any;
      const current = (await api("get", "", "b").expect(200)).body;
      expect(current.revision).toBe(before.revision + 1);
      expect(current.content).toEqual(winner.body.content);
      expect((await api("get", "/versions").expect(200)).body.items).toHaveLength(versionCount + 1);
      await api("put", "", "a", { expectedRevision: before.revision, content: named("Rejected stale retry") }).expect(409);
      saved = (await api("put", "", "b", { expectedRevision: current.revision, content: data() }).expect(200)).body;
    });
    it("keeps named ideas separate from history and restores their complete team content after starting new", async () => {
      expect((await api("get", "/drafts").expect(200)).body).toEqual([]);
      await api("get", "/drafts", "sup").expect(403);
      await api("get", "/drafts", "c").expect(404);
      await api("put", "", "a", { expectedRevision: saved.revision, content: data(), draftName: " " }).expect(400);
      saved = (await api("put", "", "a", { expectedRevision: saved.revision, content: data(), draftName: "First prototype" }).expect(200)).body;
      const ideas = (await api("get", "/drafts", "b").expect(200)).body;
      expect(ideas).toHaveLength(1); expect(ideas[0].name).toBe("First prototype");
      await api("put", "", "a", { expectedRevision: saved.revision - 1, content: data(), draftName: "Stale" }).expect(409);
      const fresh = kind === "FINAL" ? {meta:{title:"CropBot"},sections:[]} : {title:"CropBot",slides:[]};
      saved = (await api("put", "", "a", { expectedRevision: saved.revision, content: fresh, startNew:true }).expect(200)).body;
      expect((await api("get", "", "b").expect(200)).body.content).toEqual(fresh);
      expect((await api("get", "/drafts").expect(200)).body).toHaveLength(1);
      await api("post", "/restore", "b", { expectedRevision:saved.revision, versionId:ideas[0].id }).expect(201);
      saved = (await api("get").expect(200)).body;
      expect(saved.content).toEqual(data());
      expect((await api("get", "/drafts").expect(200)).body).toHaveLength(1);
      saved = (await api("put", "", "a", { expectedRevision: saved.revision, content: data() }).expect(200)).body;
    });
    it("only bookmarks explicit changed ideas and ignores repeated saves, restores and starting new",async()=>{
      const before=(await api("get","/drafts").expect(200)).body.length;
      const idea={...data(),draftExperiment:"explicit dedup",savedAt:"2026-12-06T10:00:00Z",status:"Draft"};
      saved=(await api("put","","a",{expectedRevision:saved.revision,content:idea,draftName:"Explicit idea"}).expect(200)).body;
      let list=(await api("get","/drafts").expect(200)).body;
      expect(list).toHaveLength(before+1);const version=list.find((d:any)=>d.name==="Explicit idea").id;
      saved=(await api("put","","b",{expectedRevision:saved.revision,content:{...idea,savedAt:"2026-12-06T11:00:00Z",status:"Submitted"},draftName:"Same idea again"}).expect(200)).body;
      expect((await api("get","/drafts").expect(200)).body).toHaveLength(before+1);
      saved=(await api("put","","a",{expectedRevision:saved.revision,content:{},startNew:true}).expect(200)).body;
      expect((await api("get","/drafts").expect(200)).body).toHaveLength(before+1);
      await api("post","/restore","a",{expectedRevision:saved.revision,versionId:version}).expect(201);
      saved=(await api("get").expect(200)).body;
      expect((await api("get","/drafts").expect(200)).body).toHaveLength(before+1);
      saved=(await api("put","","a",{expectedRevision:saved.revision,content:{...idea,draftExperiment:"edited explicit idea"},draftName:"Changed idea"}).expect(200)).body;
      expect((await api("get","/drafts").expect(200)).body).toHaveLength(before+2);
    });
    it("removes a saved idea for the team without deleting its immutable version, files or working draft", async () => {
      const before=(await api("get","/drafts").expect(200)).body.length;
      saved=(await api("put","","a",{expectedRevision:saved.revision,content:{...data(),draftExperiment:"unique removal idea"},draftName:"Remove this saved idea"}).expect(200)).body;
      const version=(await api("get","/drafts").expect(200)).body[0].id;
      await api("delete","/drafts/"+version,"sup").expect(403);
      await api("delete","/drafts/"+version,"c").expect(404);
      await api("delete","/drafts/"+randomUUID(),"a").expect(404);
      await api("delete","/drafts/"+version,"b").expect(200);
      await api("delete","/drafts/"+version,"a").expect(200);
      expect((await api("get","/drafts").expect(200)).body).toHaveLength(before);
      expect((await api("get","/versions/"+version).expect(200)).body.content).toEqual({...data(),draftExperiment:"unique removal idea"});
      expect((await api("get").expect(200)).body.revision).toBe(saved.revision);
    });
    if(kind==='FINAL') it("refuses foreign, removed or malformed report authors and an invented supervisor without changing group relationships", async()=>{
      const students=[{name:"a",number:"20265001"},{name:"b",number:"20265002"}];
      for(const meta of [ {students:[...students,{name:"Outsider",number:"20265003"}]}, {students:students.slice(0,1)}, {students:[{name:"Wrong",number:"20265001"},students[1]]}, {students:[null]}, {supervisor:"Invented supervisor"} ]) {
        await api("put","","a",{expectedRevision:saved.revision,content:{...data(),meta:{...baseData().meta,...meta}}}).expect(400);
      }
      saved=(await api("put","","b",{expectedRevision:saved.revision,content:{...data(),meta:{...baseData().meta,students,supervisor:"sup"}}}).expect(200)).body;
      const members=await db.$queryRaw<{student_id:string}[]>`SELECT student_id FROM labassist_student.project_students WHERE project_id=${pid}::uuid AND left_at IS NULL`;
      expect(members.map(m=>m.student_id).sort()).toEqual([ids.a,ids.b].sort());
      saved=(await api("put","","a",{expectedRevision:saved.revision,content:data()}).expect(200)).body;
    });
    if(kind==='PRESENTATION') it("keeps the explicitly shared uploaded design after Save and start new and removes it only on revocation", async()=>{
      const pptx=Buffer.from(zipSync({'[Content_Types].xml':strToU8('<Types/>'),'ppt/presentation.xml':strToU8('<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldSz cx="9144000" cy="5143500"/></p:presentation>'),'ppt/slides/slide1.xml':strToU8('<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>PRIVATE PROJECT TEXT</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>')}));
      const uploaded=(await request(app.getHttpServer()).post(`/v1/projects/${pid}/report-imports/PRESENTATION`).set('Authorization','Bearer '+tokens.a).field('expectedRevision',String(saved.revision)).attach('file',pptx,{filename:'shared-design.pptx',contentType:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}).expect(201)).body;
      saved=uploaded.document;
      await request(app.getHttpServer()).patch('/v1/report-templates/presentations/permission/'+pid).set('Authorization','Bearer '+tokens.a).send({allowed:true}).expect(200);
      const library=()=>request(app.getHttpServer()).get('/v1/report-templates/presentations').set('Authorization','Bearer '+tokens.b);
      const before=(await library().expect(200)).body.find((p:any)=>p.id===pid);
      expect(before).toBeDefined();
      saved=(await api('put','','a',{expectedRevision:saved.revision,content:saved.content,draftName:'Shared design saved idea'}).expect(200)).body;
      const idea=(await api('get','/drafts').expect(200)).body.find((d:any)=>d.name==='Shared design saved idea');
      saved=(await api('put','','a',{expectedRevision:saved.revision,content:{title:'New idea',slides:[]},startNew:true}).expect(200)).body;
      expect((await library().expect(200)).body.find((p:any)=>p.id===pid)?.sha256).toBe(before.sha256);
      await api('delete','/drafts/'+idea.id,'b').expect(200);
      expect((await library().expect(200)).body.find((p:any)=>p.id===pid)?.sha256).toBe(before.sha256);
      await request(app.getHttpServer()).get('/v1/report-templates/presentations/'+pid).set('Authorization','Bearer '+tokens.b).expect(200);
      await request(app.getHttpServer()).patch('/v1/report-templates/presentations/permission/'+pid).set('Authorization','Bearer '+tokens.b).send({allowed:false}).expect(200);
      expect((await library().expect(200)).body.some((p:any)=>p.id===pid)).toBe(false);
      await request(app.getHttpServer()).get('/v1/report-templates/presentations/'+pid).set('Authorization','Bearer '+tokens.b).expect(404);
      saved=(await api('put','','a',{expectedRevision:saved.revision,content:data()}).expect(200)).body;
    });
    it("pages through immutable draft history and restores into a new revision only", async () => {
      // Independent baseline after tests that intentionally exercise different cover/source snapshots.
      for(let i=0;i<2;i++) saved=(await api("put","","a",{expectedRevision:saved.revision,content:data(),startNew:true}).expect(200)).body;
      const priorCount = (await api("get", "/versions?limit=50").expect(200)).body.items.length;
      const listed = (await api("get", "/versions?limit=1").expect(200)).body;
      expect(listed.items).toHaveLength(1);
      expect(listed.nextBefore).toBeGreaterThan(0);
      const older = (await api("get", "/versions?limit=1&before=" + listed.nextBefore).expect(200))
        .body.items[0];
      expect(older.id).not.toBe(listed.items[0].id);
      expect((await api("get", "/versions/" + older.id).expect(200)).body.content).toEqual(data());
      await api("get", "/versions/" + older.id, "sup").expect(404);
      await api("get", "/versions?limit=99").expect(400);
      await api("post", "/restore", "sup", {
        expectedRevision: saved.revision,
        versionId: older.id,
      }).expect(403);
      await api("post", "/restore", "a", {
        expectedRevision: saved.revision,
        versionId: randomUUID(),
      }).expect(404);
      await api("post", "/restore", "a", {
        expectedRevision: saved.revision,
        versionId: older.id,
      }).expect(201);
      await api("post", "/restore", "b", {
        expectedRevision: saved.revision,
        versionId: older.id,
      }).expect(409);
      saved = (await api("get").expect(200)).body;
      expect(saved.content).toMatchObject(data());
      expect((await api("get", "/versions?limit=50").expect(200)).body.items).toHaveLength(priorCount + 1);
    });
    it("retains appearance and private image references across saves and restores", async () => {
      const image = randomUUID();
      await request(app.getHttpServer())
        .post(`/v1/projects/${pid}/report-files`)
        .set("Authorization", "Bearer " + tokens.a)
        .send({
          id: image,
          name: "diagram.png",
          base64:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq1sAAAAASUVORK5CYII=",
        })
        .expect(201);
      await db.$queryRaw`SELECT labassist_student.save_report_draft(${ids.a}::uuid,${saved.id}::uuid,${saved.revision}::int,${JSON.stringify(data())}::jsonb,'{"paper":"A4","theme":"olive"}'::jsonb,NULL,NULL,NULL,${JSON.stringify(
        [
          { file_id: image, purpose: "IMAGE", content_key: "diagram" },
          { file_id: sharedAsset, purpose: "ATTACHMENT", content_key: "labassist-report-asset-v1" },
        ],
      )}::jsonb)`;
      saved = (await api("get").expect(200)).body;
      const original = (await api("get", "/versions?limit=1").expect(200)).body.items[0];
      saved = (
        await api("put", "", "b", { expectedRevision: saved.revision, content: data() }).expect(200)
      ).body;
      const latest = (await api("get", "/versions?limit=1").expect(200)).body.items[0];
      expect((await api("get", "/versions/" + latest.id).expect(200)).body.appearance).toEqual({
        paper: "A4",
        theme: "olive",
      });
      const [copy] = await db.$queryRaw<
        { n: number }[]
      >`SELECT count(*)::int n FROM labassist_student.report_version_files WHERE version_id=${latest.id}::uuid AND file_id=${image}::uuid`;
      expect(copy.n).toBe(1);
      await api("post", "/restore", "a", {
        expectedRevision: saved.revision,
        versionId: original.id,
      }).expect(201);
      saved = (await api("get").expect(200)).body;
      const restored = (await api("get", "/versions?limit=1").expect(200)).body.items[0];
      expect((await api("get", "/versions/" + restored.id).expect(200)).body.appearance).toEqual({
        paper: "A4",
        theme: "olive",
      });
      const [restoredAsset] = await db.$queryRaw<
        { n: number }[]
      >`SELECT count(*)::int n FROM labassist_student.report_version_files WHERE version_id=${restored.id}::uuid AND file_id=${image}::uuid`;
      expect(restoredAsset.n).toBe(1);
    });
    it("submits once, preserves retry identity and locks edits when the window closes", async () => {
      const input = { expectedRevision: saved.revision, requestKey: randomUUID(), note: "Ready" };
      submitted = (await api("post", "/submissions", "a", input).expect(201)).body;
      expect((await api("post", "/submissions", "a", input).expect(201)).body.id).toBe(
        submitted.id,
      );
      await api("post", "/submissions", "a", { ...input, note: "changed" }).expect(409);
      const current = (await api("get").expect(200)).body;
      const window=(await api("get","/window","sup").expect(200)).body;
      const closed=(await api("put","/window","sup",{expectedRevision:window.revision,isOpen:false}).expect(200)).body;
      await api("put", "", "b", { expectedRevision: current.revision, content: data() }).expect(
        409,
      );
      await api("put","/window","sup",{expectedRevision:closed.revision,isOpen:true}).expect(200);
      await api("get", "/submissions/" + submitted.id, "c").expect(404);
      const wrong = kind === "FINAL" ? "PRESENTATION" : "FINAL";
      await request(app.getHttpServer())
        .get(`/v1/projects/${pid}/report-workspaces/${wrong}/submissions/${submitted.id}`)
        .set("Authorization", "Bearer " + tokens.sup)
        .expect(404);
    });
    it("opens the immutable snapshot, reviews and reopens without replacing history", async () => {
      const opened = (await api("get", "/submissions/" + submitted.id, "sup").expect(200)).body;
      expect(opened.content).toEqual(data());
      await request(app.getHttpServer())
        .get(`/v1/projects/${pid}/report-files/${sharedAsset}`)
        .set("Authorization", "Bearer " + tokens.sup)
        .expect(200);
      await request(app.getHttpServer())
        .get(`/v1/projects/${pid}/report-files/${sharedAsset}`)
        .set("Authorization", "Bearer " + tokens.c)
        .expect(404);

      const checklist = {
        requestKey: randomUUID(),
        criteria: { problem: true },
        expectedRunId: null,
      };
      await api("put", "/submissions/" + submitted.id + "/checklist", "a", checklist).expect(403);
      const checked = (
        await api("put", "/submissions/" + submitted.id + "/checklist", "sup", checklist).expect(
          200,
        )
      ).body;
      expect(
        (
          await api("put", "/submissions/" + submitted.id + "/checklist", "sup", checklist).expect(
            200,
          )
        ).body,
      ).toEqual(checked);
      await api("put", "/submissions/" + submitted.id + "/checklist", "sup", {
        ...checklist,
        requestKey: randomUUID(),
      }).expect(409);
      await api("put", "/submissions/" + submitted.id + "/checklist", "sup", {
        ...checklist,
        requestKey: randomUUID(),
        expectedRunId: checked.runId,
        criteria: { invented: true },
      }).expect(400);
      const checklistRead = (await api("get", "/submissions/" + submitted.id, "sup").expect(200))
        .body;
      expect(checklistRead.checklist).toEqual(checked);
      await api("put", "/submissions/" + submitted.id + "/checklist", "sup", {
        ...checklist,
        criteria: { problem: false },
      }).expect(409);
      const nextChecklist = {
        requestKey: randomUUID(),
        expectedRunId: checked.runId,
        criteria: { problem: true, results: false },
      };
      const newChecklist = (
        await api(
          "put",
          "/submissions/" + submitted.id + "/checklist",
          "sup",
          nextChecklist,
        ).expect(200)
      ).body;
      expect(newChecklist.runId).not.toBe(checked.runId);
      await expect(
        db.$executeRaw`UPDATE labassist_student.report_check_runs SET result='{}'::jsonb WHERE id=${checked.runId}::uuid`,
      ).rejects.toThrow();

      const comment = { requestKey: randomUUID(), body: "Keep this evidence in the discussion." };
      await api("post", "/submissions/" + submitted.id + "/comments", "a", comment).expect(403);
      const firstComment = (
        await api("post", "/submissions/" + submitted.id + "/comments", "sup", comment).expect(201)
      ).body;
      expect(
        (
          await api("post", "/submissions/" + submitted.id + "/comments", "sup", comment).expect(
            201,
          )
        ).body.id,
      ).toBe(firstComment.id);
      await api("post", "/submissions/" + submitted.id + "/comments", "sup", {
        ...comment,
        body: "Different",
      }).expect(409);

      const review = {
        requestKey: randomUUID(),
        body: "Please add measured results.",
        decision: "NEEDS_CHANGES",
      };
      await api("post", "/submissions/" + submitted.id + "/feedback", "sup", review).expect(201);
      await api("post", "/submissions/" + submitted.id + "/feedback", "a", review).expect(403);
      const current = (await api("get").expect(200)).body;
      await api("post", "/reopen", "sup", { expectedRevision: current.revision }).expect(201);
      const reopened = (await api("get").expect(200)).body;
      expect(reopened.state).toBe("DRAFT");
      saved = (
        await api("put", "", "a", { expectedRevision: reopened.revision, content: data() }).expect(
          200,
        )
      ).body;
      expect(
        (await api("get", "/submissions/" + submitted.id, "b").expect(200)).body.content,
      ).toEqual(data());
    });
    it("open submissions allow another private draft without changing the supervisor snapshot",async()=>{
      const initial=(await api("post","/submissions","a",{expectedRevision:saved.revision,requestKey:randomUUID(),note:"Before edits"}).expect(201)).body;
      const current=(await api("get").expect(200)).body;
      const changed=kind==="FINAL"?{...data(),meta:{title:"New private draft"}}:{...data(),title:"New private draft"};
      saved=(await api("put","","a",{expectedRevision:current.revision,content:changed}).expect(200)).body;
      expect(saved.state).toBe("DRAFT");
      expect((await api("get","/submissions/"+initial.id,"sup").expect(200)).body.content).toEqual(data());
      await api("put","","b",{expectedRevision:current.revision,content:data()}).expect(409);
      const replacement=(await api("post","/submissions","b",{expectedRevision:saved.revision,requestKey:randomUUID(),note:"Updated"}).expect(201)).body;
      expect(replacement.id).not.toBe(initial.id);
      expect((await api("get","/submissions/"+replacement.id,"sup").expect(200)).body.content).toEqual(changed);
      expect((await api("get","/submissions/"+initial.id,"sup").expect(200)).body.content).toEqual(data());
      saved=(await api("get").expect(200)).body;
      saved=(await api("put","","a",{expectedRevision:saved.revision,content:data()}).expect(200)).body;
    });
    it("keeps archived data readable and rejects window, review and save changes", async () => {
      await db.$executeRaw`UPDATE labassist_student.projects SET status='COMPLETED' WHERE id=${pid}::uuid`;
      try {
        await api("get").expect(200);
        await api("put", "", "a", { expectedRevision: saved.revision, content: data() }).expect(
          409,
        );
        await api("put", "/window", "sup", { expectedRevision: 0, isOpen: false }).expect(409);
        await api("post", "/reopen", "sup", { expectedRevision: saved.revision }).expect(409);
        await api("post", "/submissions/" + submitted.id + "/feedback", "sup", {
          requestKey: randomUUID(),
          body: "No",
          decision: "REVIEWED",
        }).expect(409);
      } finally {
        await db.$executeRaw`UPDATE labassist_student.projects SET status='IN_PROGRESS' WHERE id=${pid}::uuid`;
      }
    });
  });
});
