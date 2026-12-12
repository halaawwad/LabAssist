import "reflect-metadata";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as argon2 from "argon2";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Database } from "../../src/database/database.service";
import { Mailer } from "../../src/mail/services/mailer.service";
import { LEARNING_AI_PROVIDER, LearningAiError, type LearningAiRequest } from "../../src/learning-hub/learning-ai";
import { LearningReminderService } from "../../src/learning-hub/learning-progress.service";
import { palestineParts } from "../../src/learning-hub/plan-rules";

const AI_ENV = {
  LEARNING_AI_PROVIDER: "gemini",
  LEARNING_AI_PAID_REQUESTS_ENABLED: "true",
  LEARNING_AI_MONTHLY_BUDGET_USD: "5",
  LEARNING_AI_INPUT_USD_PER_MTOK: "1",
  LEARNING_AI_OUTPUT_USD_PER_MTOK: "4",
  LEARNING_AI_WORKSPACE_DAILY_LIMIT: "50",
  LEARNING_AI_DAILY_LIMIT_ENABLED: "true",
};
const planFor = (req: LearningAiRequest<unknown>) => {
  const n = Number(/N=(\d+)/.exec(req.input)![1]);
  const t = (key: string, week: number, category: string, extra = {}) => ({
    key, week, title: `${category} work ${key}`, description: "", category, dependsOn: [], estimatedHours: 4, learningFocus: "", sourceRefs: [], ...extra,
  });
  return {
    summary: "Greenhouse plan",
    reply: "Plan ready",
    weeks: [{ week: 1, goal: "Design", milestone: "Design reviewed" }],
    tasks: [
      t("T1", 1, "HARDWARE", { title: "Wire the ESP32 module to the relay", learningFocus: "GPIO basics; relay driving", sourceRefs: ["catalog:lh_esp32"] }),
      t("T2", 1, "INTEGRATION", { title: "Read the soil sensor", learningFocus: "GPIO basics" }),
      t("T3", Math.min(2, n), "TESTING"),
      t("T4", Math.min(3, n), "DEBUGGING"),
      t("T5", n, "DOCUMENTATION"),
      t("T6", n, "DEFENSE"),
    ],
  };
};
const lessonFor = (req: LearningAiRequest<unknown>) => ({
  overview: "How the ESP32 drives the relay at 3.3 V logic and a 12 V pump.",
  sections: [
    { kind: "CONCEPT", heading: "GPIO outputs", body: "A GPIO pin switches the relay input.", code: "", sourceRefs: ["catalog:lh_esp32", "invented:9"] },
    { kind: "PROGRAMMING", heading: "Toggling the relay", body: "Set the pin high to switch on.", code: "digitalWrite(RELAY_PIN, HIGH);", sourceRefs: [] },
  ],
  keyPoints: ["Check the datasheet for limits"],
  _topic: /TOPIC: (.*)/.exec(req.input)?.[1],
});

describe("Sprint 8 Batch 3: on-demand learning, progress, reminders, supervision", () => {
  let app: any, db: Database, ws: string, pid: string, other: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const calls: LearningAiRequest<unknown>[] = [];
  let delay = 0;
  let behavior: (req: LearningAiRequest<unknown>) => unknown = (req) => (req.schemaName === "topic_lesson" ? lessonFor(req) : planFor(req));
  const provider = {
    name: "mock",
    model: "mock-model",
    generate: jest.fn(async (req: LearningAiRequest<unknown>) => {
      calls.push(req);
      if (delay) await new Promise((r) => setTimeout(r, delay));
      const raw = behavior(req);
      if (raw instanceof Error) throw raw;
      const value = req.validate(raw);
      if (value === null) throw new LearningAiError("bad-response", true, { inputTokens: 10, outputTokens: 5 });
      return { value, usage: { inputTokens: 1000, outputTokens: 500 } };
    }),
  };
  const http = (method: "get" | "post" | "patch", path: string, who = "a", body?: unknown) => {
    const r = (request(app.getHttpServer()) as any)[method]("/v1" + path);
    if (who) r.set("Authorization", "Bearer " + tokens[who]);
    return body === undefined ? r : r.send(body);
  };
  const base = () => `/learning-hub/workspaces/${ws}`;
  const approved = async (who = "a") => (await http("get", `${base()}/plan`, who).expect(200)).body.approved;
  const task = async (key: string) => (await approved()).tasks.find((t: any) => t.key === key);
  const lessonCalls = () => calls.filter((c) => c.schemaName === "topic_lesson").length;
  const reminders = async (who: string) =>
    ((await http("get", "/notifications", who).expect(200)).body as any[]).filter((n) => n.kind === "LEARNING_HUB" && String(n.data.action).startsWith("TASK_REMINDER"));

  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test")) throw Error("Disposable test database required");
    Object.assign(process.env, AI_ENV);
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer).useValue({ send: async () => {} })
      .overrideProvider(LEARNING_AI_PROVIDER).useValue(provider)
      .compile();
    app = configureApp(mod.createNestApplication(), { logRequest: () => {} });
    await app.init();
    db = app.get(Database);
    await db.$executeRawUnsafe("TRUNCATE labassist_student.accounts CASCADE");
    await db.$executeRawUnsafe("TRUNCATE labassist_student.learning_ai_usage");
    const hash = await argon2.hash("LearningB3123!");
    const login = async (role: string, identifier: string) =>
      (await request(app.getHttpServer()).post("/v1/auth/login").send({ role, identifier, password: "LearningB3123!" }).expect(201)).body.accessToken;
    ids.head = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Head','b3.head@najah.edu','ACTIVE',${hash},now()) RETURNING id`)[0].id;
    for (const [k, n] of [["sup", "4401"], ["sup2", "4402"]]) {
      ids[k] = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,created_by,status,password_hash,activated_at) VALUES('SUPERVISOR',${k},${`${k}.b3@najah.edu`},${n},${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
      tokens[k] = await login("SUPERVISOR", n);
    }
    for (const [k, n] of Object.entries({ a: "20268001", b: "20268002", c: "20268003", d: "20268004" })) {
      ids[k] = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,university_number,created_by,status,password_hash,activated_at) VALUES('STUDENT',${"Student " + k.toUpperCase()},${`s${n}@stu.najah.edu`},${n},${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
      tokens[k] = await login("STUDENT", `s${n}@stu.najah.edu`);
    }
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) VALUES('lh_cat','LH','LH',987650) ON CONFLICT DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition) VALUES('lh_model',1,'LH model','{}'::jsonb) ON CONFLICT DO NOTHING`;
    for (const [key, name, volts] of [["lh_esp32", "ESP32 module", 3.3], ["lh_relay", "Relay module", null]] as const)
      await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description,typical_supply_voltage,active) VALUES(${key},'lh_model',1,'lh_cat',${name},${name},'Module',${volts},true) ON CONFLICT(key) DO NOTHING`;
    await db.$transaction(async (tx) => {
      const term = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.academic_terms(name,starts_on) VALUES('B3 test',current_date) RETURNING id`)[0].id;
      await tx.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term}::uuid)`;
      for (const s of ["a", "b", "c", "d"]) await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${ids[s]}::uuid,${term}::uuid)`;
      for (const group of [["a", "b"], ["c", "d"]]) {
        const p = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term}::uuid,'Greenhouse',${ids.head}::uuid) RETURNING id`)[0].id;
        await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${p}::uuid,${ids.sup}::uuid)`;
        for (const s of group) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id) VALUES(${p}::uuid,${term}::uuid,${ids[s]}::uuid)`;
        if (group[0] === "a") pid = p;
        else other = p;
      }
      await tx.$executeRaw`INSERT INTO labassist_student.semester_settings(term_id,semester_type,starts_on,ends_on,updated_by) VALUES(${term}::uuid,'REGULAR',(now() AT TIME ZONE 'Asia/Hebron')::date-3,(now() AT TIME ZONE 'Asia/Hebron')::date+40,${ids.head}::uuid)`;
    });
    const snapshot = JSON.stringify({ summary: "ESP32 greenhouse", parts: [{ key: "lh_esp32", quantity: 1, role: "controller" }, { key: "lh_relay", quantity: 1, role: "pump" }], missing: [] });
    ids.analysis = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.project_ai_analyses(project_id,created_by,title,original_description,original_snapshot,snapshot) VALUES(${pid}::uuid,${ids.a}::uuid,'Greenhouse','ESP32 drives a pump relay',${snapshot}::jsonb,${snapshot}::jsonb) RETURNING id`)[0].id;
    ws = (await http("post", "/learning-hub/workspaces", "a", { projectId: pid, title: "Greenhouse build", focus: "HARDWARE_EMBEDDED", analysisId: ids.analysis, coreIdea: "PRIVATE_IDEA_NOTE" }).expect(201)).body.id;
    await http("patch", base(), "a", { implementationNotes: "PRIVATE_IMPLEMENTATION_NOTE" }).expect(200);
    await http("post", `${base()}/invitations`, "a", { accountId: ids.b }).expect(201);
    const invitation = (await http("get", "/learning-hub", "b").expect(200)).body.invitations[0].id;
    await http("post", `/learning-hub/invitations/${invitation}/accept`, "b").expect(201);
    const gen = await http("post", `${base()}/plan/draft/generate`, "a", {});
    if (gen.status !== 201) throw Error(JSON.stringify(gen.body));
    const draft = gen.body.draft;
    await http("post", `${base()}/plan/draft/messages`, "a", { expectedRevision: draft.revision, message: "PRIVATE_DISCUSSION_MESSAGE" }).expect(201);
    const revised = (await http("get", `${base()}/plan`, "a").expect(200)).body.draft;
    await http("post", `${base()}/plan/draft/approve`, "a", { expectedRevision: revised.revision }).expect(201);
  });
  afterAll(async () => {
    for (const key of Object.keys(AI_ENV)) delete process.env[key];
    await app?.close();
  });

  it("offers deterministic topic titles per task without AI calls and enforces access", async () => {
    const before = calls.length;
    const t1 = await task("T1");
    const topics = (await http("get", `${base()}/plan/tasks/${t1.id}/topics`, "a").expect(200)).body;
    const titles = topics.topics.map((t: any) => t.title);
    expect(titles).toEqual(expect.arrayContaining(["GPIO basics", "Relay driving", "ESP32 module: how it works", "Wiring the ESP32 module", "Safe circuit assembly and wiring practice"]));
    expect(topics.topics.every((t: any) => t.lesson === "NONE")).toBe(true);
    const again = (await http("get", `${base()}/plan/tasks/${t1.id}/topics`, "b").expect(200)).body;
    expect(again.topics.map((t: any) => t.key)).toEqual(topics.topics.map((t: any) => t.key));
    expect(calls.length).toBe(before);
    await http("get", `${base()}/plan/tasks/${t1.id}/topics`, "").expect(401);
    await http("get", `${base()}/plan/tasks/${t1.id}/topics`, "sup").expect(403);
    await http("get", `${base()}/plan/tasks/${t1.id}/topics`, "c").expect(404);
    await http("post", `${base()}/plan/tasks/${t1.id}/topics/${topics.topics[0].key}/lesson`, "c").expect(404);
    await http("post", `${base()}/plan/tasks/${t1.id}/topics/concept-0000000000000000/lesson`, "a").expect(404);
    await http("post", `${base()}/plan/tasks/${t1.id}/topics/BAD/lesson`, "a").expect(400);
  });

  it("generates a selected lesson once under concurrency, attributes sources and reuses it for every member", async () => {
    const t1 = await task("T1");
    const topic = (await http("get", `${base()}/plan/tasks/${t1.id}/topics`, "a").expect(200)).body.topics.find((t: any) => t.title === "GPIO basics");
    delay = 400;
    const [ra, rb] = await Promise.all([
      http("post", `${base()}/plan/tasks/${t1.id}/topics/${topic.key}/lesson`, "a"),
      http("post", `${base()}/plan/tasks/${t1.id}/topics/${topic.key}/lesson`, "b"),
    ]);
    delay = 0;
    expect([ra.status, rb.status]).toEqual([201, 201]);
    expect([ra.body.status, rb.body.status].sort()).toEqual(["GENERATING", "READY"]);
    expect(lessonCalls()).toBe(1);
    const shared = (await http("get", `${base()}/lessons/${topic.key}`, "b").expect(200)).body;
    expect(shared.status).toBe("READY");
    expect(shared.lesson.content.overview).toContain("3.3 V");
    expect(shared.lesson.content.overview).toContain("[value: check the datasheet]");
    expect(shared.lesson.content.sections[0].sourceRefs).toEqual(["catalog:lh_esp32"]);
    expect(shared.lesson.sources).toEqual([expect.objectContaining({ id: "catalog:lh_esp32", type: "catalog" })]);
    // The same topic on another task reuses the stored lesson.
    const t2 = await task("T2");
    const t2Topics = (await http("get", `${base()}/plan/tasks/${t2.id}/topics`, "b").expect(200)).body.topics;
    expect(t2Topics.find((t: any) => t.key === topic.key)).toMatchObject({ lesson: "READY" });
    expect((await http("post", `${base()}/plan/tasks/${t2.id}/topics/${topic.key}/lesson`, "b").expect(201)).body.status).toBe("READY");
    expect(lessonCalls()).toBe(1);
    expect((await http("get", `${base()}/lessons`, "b").expect(200)).body).toEqual([expect.objectContaining({ topicKey: topic.key, title: "GPIO basics" })]);
    await http("get", `${base()}/lessons/${topic.key}`, "c").expect(404);
    // Opening a lesson never completes the task.
    expect((await task("T1")).status).toBe("TODO");
    const [usage] = await db.$queryRaw<any[]>`SELECT count(*)::int AS n FROM labassist_student.learning_ai_usage WHERE purpose='LESSON_GENERATE'`;
    expect(usage.n).toBe(1);
  });

  it("recovers from failures and keeps cached lessons available when AI is off or limited", async () => {
    const t1 = await task("T1");
    const topics = (await http("get", `${base()}/plan/tasks/${t1.id}/topics`, "a").expect(200)).body.topics;
    const wiring = topics.find((t: any) => t.title === "Wiring the ESP32 module");
    const cached = topics.find((t: any) => t.title === "GPIO basics");
    behavior = () => new LearningAiError("server-error", true);
    expect((await http("post", `${base()}/plan/tasks/${t1.id}/topics/${wiring.key}/lesson`, "a").expect(503)).body.code).toBe("ai-server-error");
    expect((await http("get", `${base()}/lessons/${wiring.key}`, "a").expect(200)).body).toMatchObject({ status: "FAILED", errorCode: "ai-server-error" });
    behavior = (req) => (req.schemaName === "topic_lesson" ? lessonFor(req) : planFor(req));

    process.env.LEARNING_AI_PAID_REQUESTS_ENABLED = "false";
    expect((await http("post", `${base()}/plan/tasks/${t1.id}/topics/${wiring.key}/lesson`, "a").expect(503)).body.code).toBe("paid-requests-disabled");
    expect((await http("post", `${base()}/plan/tasks/${t1.id}/topics/${cached.key}/lesson`, "a").expect(201)).body.status).toBe("READY");
    expect((await http("get", `${base()}/lessons/${cached.key}`, "b").expect(200)).body.status).toBe("READY");
    await http("patch", `${base()}/plan/tasks/${t1.id}/status`, "a", { status: "IN_PROGRESS" }).expect(200);
    await http("patch", `${base()}/plan/tasks/${t1.id}/status`, "a", { status: "TODO" }).expect(200);
    process.env.LEARNING_AI_PAID_REQUESTS_ENABLED = "true";

    process.env.LEARNING_AI_WORKSPACE_DAILY_LIMIT = "0";
    expect((await http("post", `${base()}/plan/tasks/${t1.id}/topics/${wiring.key}/lesson`, "a").expect(429)).body.code).toBe("daily-limit");
    process.env.LEARNING_AI_DAILY_LIMIT_ENABLED = "false";
    process.env.LEARNING_AI_MONTHLY_BUDGET_USD = "0.00001";
    expect((await http("post", `${base()}/plan/tasks/${t1.id}/topics/${wiring.key}/lesson`, "a").expect(429)).body.code).toBe("budget-exhausted");
    process.env.LEARNING_AI_MONTHLY_BUDGET_USD = "5";
    expect((await http("post", `${base()}/plan/tasks/${t1.id}/topics/${wiring.key}/lesson`, "b").expect(201)).body.status).toBe("READY");
    process.env.LEARNING_AI_DAILY_LIMIT_ENABLED = "true";
    process.env.LEARNING_AI_WORKSPACE_DAILY_LIMIT = "50";
  });

  it("lets any member mark tasks done or undo them, with conflict protection and shared progress", async () => {
    const t1 = await task("T1");
    let state = (await http("patch", `${base()}/plan/tasks/${t1.id}/status`, "a", { status: "DONE", expectedStatus: "TODO" }).expect(200)).body.approved;
    expect(state.tasks.find((t: any) => t.key === "T1")).toMatchObject({ status: "DONE", completedBy: { id: ids.a } });
    expect(state.progress).toMatchObject({ total: 6, completed: 1, remaining: 5, percent: 17, currentWeek: 1 });
    expect((await approved("b")).progress.completed).toBe(1);
    expect((await http("patch", `${base()}/plan/tasks/${t1.id}/status`, "b", { status: "DONE", expectedStatus: "TODO" }).expect(409)).body.code).toBe("stale-task");
    state = (await http("patch", `${base()}/plan/tasks/${t1.id}/status`, "b", { status: "TODO", expectedStatus: "DONE" }).expect(200)).body.approved;
    expect(state.tasks.find((t: any) => t.key === "T1")).toMatchObject({ status: "TODO", completedAt: null, completedBy: null });
    const t2 = await task("T2");
    const race = await Promise.all(["a", "b"].map((who) => http("patch", `${base()}/plan/tasks/${t2.id}/status`, who, { status: "DONE", expectedStatus: "TODO" })));
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    await http("patch", `${base()}/plan/tasks/${t2.id}/status`, "sup", { status: "TODO" }).expect(403);
    await http("patch", `${base()}/plan/tasks/${t2.id}/status`, "c", { status: "TODO" }).expect(404);
    await http("patch", `${base()}/plan/tasks/${t2.id}/status`, "a", { status: "TODO", expectedStatus: "DONE" }).expect(200);
  });

  it("keeps overdue tasks visible until completed or rescheduled through an approved change", async () => {
    const plan = await approved();
    await db.$executeRaw`UPDATE labassist_student.learning_plan_weeks SET starts_on=starts_on-7,ends_on=ends_on-7 WHERE plan_id=${plan.id}::uuid`;
    await db.$executeRaw`UPDATE labassist_student.learning_plans SET starts_on=starts_on-7 WHERE id=${plan.id}::uuid`;
    let state = await approved();
    expect(state.tasks.filter((t: any) => t.overdue).map((t: any) => t.key)).toEqual(["T1", "T2"]);
    expect(state.progress).toMatchObject({ overdue: 2, currentWeek: 2 });
    expect(state.progress.weekly).toHaveLength(2);
    state = (await http("patch", `${base()}/plan/tasks/${state.tasks[0].id}/status`, "b", { status: "DONE" }).expect(200)).body.approved;
    expect(state.progress.overdue).toBe(1);
    behavior = (req) => (req.schemaName === "reschedule" ? { reason: "Catch up", moves: [{ taskKey: "T2", toWeek: 2 }] } : planFor(req));
    const proposed = (await http("post", `${base()}/plan/reschedule`, "a", { expectedRevision: state.revision }).expect(201)).body.approved;
    expect(proposed.progress.overdue).toBe(1);
    const applied = (await http("post", `${base()}/plan/reschedule/apply`, "b", { expectedRevision: proposed.revision }).expect(201)).body.approved;
    expect(applied.progress.overdue).toBe(0);
    behavior = (req) => (req.schemaName === "topic_lesson" ? lessonFor(req) : planFor(req));
  });

  it("gives supervisors read-only plans and progress without private content", async () => {
    const plans = (await http("get", "/learning-hub/supervision/plans", "sup").expect(200)).body;
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ projectId: pid, workspaceId: ws, archived: false, progress: { total: 6, completed: 1 } });
    expect(plans[0].tasks[0]).toEqual(expect.objectContaining({ key: "T1", status: "DONE", overdue: false }));
    const body = JSON.stringify(plans);
    for (const secret of ["PRIVATE_DISCUSSION_MESSAGE", "PRIVATE_IMPLEMENTATION_NOTE", "PRIVATE_IDEA_NOTE", "GPIO outputs", "learningFocus", "messages", "sources", "draft"]) expect(body).not.toContain(secret);
    expect((await http("get", `/learning-hub/supervision/plans?projectId=${pid}`, "sup").expect(200)).body).toHaveLength(1);
    expect((await http("get", `/learning-hub/supervision/plans?projectId=${other}`, "sup").expect(200)).body).toEqual([]);
    expect((await http("get", "/learning-hub/supervision/plans", "sup2").expect(200)).body).toEqual([]);
    await http("get", "/learning-hub/supervision/plans", "a").expect(403);
    await http("get", "/learning-hub/supervision/plans?projectId=nope", "sup").expect(400);
    await http("get", `${base()}/plan`, "sup").expect(403);
    await http("get", `${base()}/lessons`, "sup").expect(403);
    await http("post", "/learning-hub/supervision/plans", "sup").expect(404);
  });

  it("schedules deterministic task reminders in Palestine time with deduplication and no AI", async () => {
    const service = app.get(LearningReminderService);
    const plan = await approved();
    const before = calls.length;
    /** UTC instant for a Palestine local date and time. */
    const at = (date: string, time: string) => {
      for (const offset of [2, 3]) {
        const d = new Date(`${date}T${time}:00Z`);
        d.setUTCHours(d.getUTCHours() - offset);
        const p = palestineParts(d);
        if (p.date === date && p.minutes === Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) return d;
      }
      throw Error("bad time");
    };
    const day = (weekday: number) => {
      const d = new Date(plan.weeks[1].startsOn + "T12:00:00Z");
      while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    };
    expect(await service.process(at(day(0), "07:59"))).toBe(0);
    expect(await service.process(at(day(0), "08:00"))).toBe(2);
    expect(await service.process(at(day(0), "08:01"))).toBe(0);
    expect(await service.process(at(day(1), "21:00"))).toBe(0);
    expect(await service.process(at(day(5), "08:00"))).toBe(0);
    expect(await service.process(at(day(6), "09:00"))).toBe(0);
    const morning = await reminders("b");
    expect(morning).toHaveLength(1);
    expect(morning[0].data).toMatchObject({ action: "TASK_REMINDER_MORNING", workspaceId: ws, taskKeys: ["T2", "T3"] });
    expect(morning[0].body).toContain("T2 Read the soil sensor");
    expect(morning[0].body).toContain("صباح الخير");
    expect(await reminders("a")).toHaveLength(1);
    expect(await reminders("c")).toHaveLength(0);
    expect(await service.process(at(day(3), "21:00"))).toBe(2);
    expect(await service.process(at(day(3), "23:30"))).toBe(0);
    // Evening reminders only while work is incomplete.
    for (const t of (await approved()).tasks.filter((t: any) => t.week <= 2 && t.status !== "DONE"))
      await http("patch", `${base()}/plan/tasks/${t.id}/status`, "a", { status: "DONE" }).expect(200);
    expect(await service.process(at(day(4), "21:00"))).toBe(0);
    expect(await service.process(at(day(4), "08:00"))).toBe(0);
    expect((await reminders("b")).map((r) => r.data.action).sort()).toEqual(["TASK_REMINDER_EVENING", "TASK_REMINDER_MORNING"]);
    expect(calls.length).toBe(before);
  });
});
