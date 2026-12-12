import "reflect-metadata";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as argon2 from "argon2";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Database } from "../../src/database/database.service";
import { Mailer } from "../../src/mail/services/mailer.service";
import { LEARNING_AI_PROVIDER, LearningAiError, type LearningAiRequest } from "../../src/learning-hub/learning-ai";
import { LearningRetrievalService, MAX_CONTEXT_CHARS } from "../../src/learning-hub/learning-retrieval";

const AI_ENV = {
  LEARNING_AI_PROVIDER: "gemini",
  LEARNING_AI_PAID_REQUESTS_ENABLED: "true",
  LEARNING_AI_MONTHLY_BUDGET_USD: "5",
  LEARNING_AI_INPUT_USD_PER_MTOK: "1",
  LEARNING_AI_OUTPUT_USD_PER_MTOK: "4",
  LEARNING_AI_WORKSPACE_DAILY_LIMIT: "50",
};
/** A plan shaped like a model answer, sized to the window the server offers. */
const planFor = (req: LearningAiRequest<unknown>, reply = "Initial plan ready") => {
  const n = Number(/N=(\d+)/.exec(req.input)![1]);
  const w = (x: number) => Math.min(x, n);
  const t = (key: string, week: number, category: string, dependsOn: string[] = [], extra = {}) => ({
    key, week, title: `${category} work ${key}`, description: "", category, dependsOn, estimatedHours: 4, learningFocus: "Read the module guide", sourceRefs: [], ...extra,
  });
  return {
    summary: "Build the greenhouse controller step by step.",
    reply,
    weeks: [{ week: 1, goal: "Design", milestone: "Design reviewed" }],
    tasks: [
      t("T1", 1, "DESIGN", [], { description: "Power the ESP32 at 3.3 V and the pump relay at 12 V", sourceRefs: ["catalog:lh_esp32", "invented:1"], learningFocus: "GPIO basics from the ESP32 guide" }),
      t("T2", 1, "PROCUREMENT", ["T1"]),
      t("T3", w(2), "HARDWARE", ["T2"]),
      t("T4", w(2), "FIRMWARE", ["T3"]),
      t("T5", w(3), "TESTING", ["T4"]),
      t("T6", w(3), "DEBUGGING", ["T5"]),
      t("T7", n, "DOCUMENTATION"),
      t("T8", n, "DEFENSE", ["T7"]),
    ],
  };
};

describe("Sprint 8 AI planning engine", () => {
  let app: any, db: Database, ws: string, pid: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const calls: LearningAiRequest<unknown>[] = [];
  let behavior: (req: LearningAiRequest<unknown>) => unknown = (req) => planFor(req);
  const provider = {
    name: "mock",
    model: "mock-model",
    generate: jest.fn(async (req: LearningAiRequest<unknown>) => {
      calls.push(req);
      const raw = behavior(req);
      if (raw instanceof Error) throw raw;
      const value = req.validate(raw);
      if (value === null) throw new LearningAiError("bad-response", true, { inputTokens: 100, outputTokens: 50 });
      return { value, usage: { inputTokens: 1000, outputTokens: 500 } };
    }),
  };
  const http = (method: "get" | "post" | "patch", path: string, who = "a", body?: unknown) => {
    const r = (request(app.getHttpServer()) as any)[method]("/v1" + path);
    if (who) r.set("Authorization", "Bearer " + tokens[who]);
    return body === undefined ? r : r.send(body);
  };
  const plan = (suffix = "", who = "a", method: "get" | "post" | "patch" = "get", body?: unknown) => http(method, `/learning-hub/workspaces/${ws}/plan${suffix}`, who, body);
  const learningInbox = async (who: string) =>
    ((await http("get", "/notifications", who).expect(200)).body as any[]).filter((n) => n.kind === "LEARNING_HUB").map((n) => n.data.action);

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
    const hash = await argon2.hash("LearningPlan123!");
    const login = async (role: string, identifier: string) =>
      (await request(app.getHttpServer()).post("/v1/auth/login").send({ role, identifier, password: "LearningPlan123!" }).expect(201)).body.accessToken;
    ids.head = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Head','lp.head@najah.edu','ACTIVE',${hash},now()) RETURNING id`)[0].id;
    ids.sup = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,created_by,status,password_hash,activated_at) VALUES('SUPERVISOR','Supervisor','lp.sup@najah.edu','4301',${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
    for (const [k, n] of Object.entries({ a: "20267001", b: "20267002", c: "20267003", d: "20267004" })) {
      ids[k] = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,university_number,created_by,status,password_hash,activated_at) VALUES('STUDENT',${"Student " + k.toUpperCase()},${`s${n}@stu.najah.edu`},${n},${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
      tokens[k] = await login("STUDENT", `s${n}@stu.najah.edu`);
    }
    tokens.sup = await login("SUPERVISOR", "4301");
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) VALUES('lh_cat','LH','LH',987650) ON CONFLICT DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition) VALUES('lh_model',1,'LH model','{}'::jsonb) ON CONFLICT DO NOTHING`;
    for (const [key, name, description, volts] of [["lh_esp32", "ESP32 module", "Wi-Fi microcontroller module for greenhouse control", 3.3], ["lh_relay", "Relay module", "Switches the pump", null], ["lh_servo", "Servo IRRELEVANT_PART", "Hobby servo motor", 5]] as const)
      await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description,typical_supply_voltage,active) VALUES(${key},'lh_model',1,'lh_cat',${name},${name},${description},${volts},true) ON CONFLICT(key) DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_documents(part_key,url,title,publisher,format,reference_scope) VALUES('lh_esp32','https://example.com/esp32.pdf','ESP32 datasheet','Espressif','PDF','exact') ON CONFLICT DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_documents(part_key,url,title,publisher,format,reference_scope) VALUES('lh_servo','https://example.com/servo-IRRELEVANT.pdf','Servo datasheet','Maker','PDF','exact') ON CONFLICT DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_guides(part_key,version,language,content) VALUES('lh_esp32',1,'en','{"steps":["Connect GPIO to the relay input through the module header"]}'::jsonb) ON CONFLICT DO NOTHING`;
    const lesson = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.learning_lessons(slug,version,title_en,title_ar,content,circuit_data,expected_result_en,expected_result_ar) VALUES(${"lh-relay-" + Date.now()},1,'Driving a relay','تشغيل مرحل','{"text":"Relay basics"}'::jsonb,'{"parts":[],"wires":[]}'::jsonb,'The pump switches on','يعمل المضخ') RETURNING id`)[0].id;
    await db.$executeRaw`INSERT INTO labassist_student.learning_lesson_parts(lesson_id,catalog_key) VALUES(${lesson}::uuid,'lh_relay')`;

    await db.$transaction(async (tx) => {
      const term = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.academic_terms(name,starts_on) VALUES('Plan test',current_date) RETURNING id`)[0].id;
      await tx.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term}::uuid)`;
      for (const s of ["a", "b", "c", "d"]) await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${ids[s]}::uuid,${term}::uuid)`;
      for (const group of [["a", "b"], ["c", "d"]]) {
        const p = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term}::uuid,'Greenhouse',${ids.head}::uuid) RETURNING id`)[0].id;
        await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${p}::uuid,${ids.sup}::uuid)`;
        for (const s of group) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id) VALUES(${p}::uuid,${term}::uuid,${ids[s]}::uuid)`;
        if (group[0] === "a") pid = p;
      }
      ids.term = term;
    });
    const snapshot = JSON.stringify({ summary: "ESP32 greenhouse monitor", parts: [{ key: "lh_esp32", quantity: 1, role: "controller" }, { key: "lh_relay", quantity: 1, role: "pump switch" }], missing: [] });
    ids.analysis = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.project_ai_analyses(project_id,created_by,title,original_description,original_snapshot,snapshot) VALUES(${pid}::uuid,${ids.a}::uuid,'Greenhouse monitor','ESP32 reads soil moisture and drives a pump relay',${snapshot}::jsonb,${snapshot}::jsonb) RETURNING id`)[0].id;
    await db.$executeRaw`INSERT INTO labassist_student.project_budgets(project_id,currency,amount,created_by,updated_by) VALUES(${pid}::uuid,'ILS',500,${ids.a}::uuid,${ids.a}::uuid)`;
    for (const [name, key] of [["ESP32 dev board", "lh_esp32"], ["Pump relay", "lh_relay"]])
      await db.$executeRaw`INSERT INTO labassist_student.project_bom_items(project_id,name,quantity_required,catalog_key,created_by,updated_by) VALUES(${pid}::uuid,${name},1,${key},${ids.a}::uuid,${ids.a}::uuid)`;
    // Private data that must never reach the model.
    await db.$executeRaw`INSERT INTO labassist_student.personal_notes(student_id,body) VALUES(${ids.b}::uuid,'PRIVATE_NOTE_SENTINEL')`;
    await db.$executeRaw`INSERT INTO labassist_student.project_ai_analysis_drafts(project_id,student_id,description) VALUES(${pid}::uuid,${ids.b}::uuid,'PRIVATE_DRAFT_SENTINEL')`;
    ws = (await http("post", "/learning-hub/workspaces", "a", { projectId: pid, title: "Greenhouse build", focus: "HARDWARE_EMBEDDED", analysisId: ids.analysis }).expect(201)).body.id;
    await http("post", `/learning-hub/workspaces/${ws}/invitations`, "a", { accountId: ids.b }).expect(201);
    const invitation = (await http("get", "/learning-hub", "b").expect(200)).body.invitations[0].id;
    await http("post", `/learning-hub/invitations/${invitation}/accept`, "b").expect(201);
  });
  afterAll(async () => {
    for (const key of Object.keys(AI_ENV)) delete process.env[key];
    await app?.close();
  });

  it("enforces membership, semester and AI configuration before planning", async () => {
    await plan("", "").expect(401);
    await plan("", "sup").expect(403);
    await plan("", "c").expect(404);
    await plan("/draft/generate", "c", "post", {}).expect(404);
    expect((await plan("/draft/generate", "a", "post", {}).expect(409)).body.code).toBe("semester-required");
    await db.$executeRaw`INSERT INTO labassist_student.semester_settings(term_id,semester_type,starts_on,ends_on,updated_by) VALUES(${ids.term}::uuid,'REGULAR',(now() AT TIME ZONE 'Asia/Hebron')::date-7,(now() AT TIME ZONE 'Asia/Hebron')::date+34,${ids.head}::uuid)`;
    process.env.LEARNING_AI_PAID_REQUESTS_ENABLED = "false";
    expect((await plan("/draft/generate", "a", "post", {}).expect(503)).body.code).toBe("paid-requests-disabled");
    process.env.LEARNING_AI_PAID_REQUESTS_ENABLED = "true";
    expect(calls).toHaveLength(0);
    expect((await plan().expect(200)).body).toMatchObject({ approved: null, draft: null, ai: { available: true, provider: "mock" }, requirements: { adopted: true, semester: true, archived: false } });
  });

  it("grounds the draft in relevant, attributed project knowledge without private data", async () => {
    const state = (await plan("/draft/generate", "a", "post", {}).expect(201)).body;
    const input = calls[0].input;
    for (const expected of ["[analysis:", "[bom:", "[catalog:lh_esp32]", "Typical supply voltage: 3.3 V", "https://example.com/esp32.pdf", "[guide:lh_esp32:en]", "[lesson:", "N=5 weeks"]) expect(input).toContain(expected);
    for (const forbidden of ["IRRELEVANT", "lh_servo", "PRIVATE_NOTE_SENTINEL", "PRIVATE_DRAFT_SENTINEL", "@stu.najah.edu", "Student A", "Student B"]) expect(input).not.toContain(forbidden);
    expect(calls[0].system).toContain("hardware and embedded programming only");
    const draft = state.draft;
    expect(draft).toMatchObject({ status: "DRAFT", revision: 0, warnings: [] });
    expect(draft.weeks).toHaveLength(5);
    expect(draft.tasks.map((t: any) => t.category)).toEqual(["DESIGN", "PROCUREMENT", "HARDWARE", "FIRMWARE", "TESTING", "DEBUGGING", "DOCUMENTATION", "DEFENSE"]);
    expect(draft.tasks[0]).toMatchObject({ description: "Power the ESP32 at 3.3 V and the pump relay at [value: check the datasheet]", sourceRefs: ["catalog:lh_esp32"] });
    expect(draft.sources.map((s: any) => s.id)).toEqual(expect.arrayContaining(["catalog:lh_esp32", "datasheet:lh_esp32:1"]));
    expect(draft.messages).toEqual([expect.objectContaining({ role: "ASSISTANT", body: "Initial plan ready", author: null })]);
    const [usage] = await db.$queryRaw<any[]>`SELECT status,cost_usd::float AS cost,provider,purpose FROM labassist_student.learning_ai_usage`;
    expect(usage).toEqual({ status: "SUCCEEDED", cost: 0.003, provider: "mock", purpose: "PLAN_GENERATE" });
  });

  it("records AI failures and budget limits without changing the draft", async () => {
    const before = (await plan().expect(200)).body.draft;
    behavior = () => new LearningAiError("timeout", true);
    expect((await plan("/draft/generate", "a", "post", { expectedRevision: 0 }).expect(503)).body).toMatchObject({ code: "ai-timeout" });
    behavior = (req) => ({ ...planFor(req), tasks: planFor(req).tasks.map((t) => (t.key === "T1" ? { ...t, dependsOn: ["T2"] } : t)) });
    expect((await plan("/draft/generate", "a", "post", { expectedRevision: 0 }).expect(503)).body.code).toBe("ai-bad-response");
    behavior = (req) => planFor(req);
    process.env.LEARNING_AI_MONTHLY_BUDGET_USD = "0.01";
    const calledBefore = calls.length;
    expect((await plan("/draft/generate", "a", "post", { expectedRevision: 0 }).expect(429)).body.code).toBe("budget-exhausted");
    expect(calls).toHaveLength(calledBefore);
    process.env.LEARNING_AI_MONTHLY_BUDGET_USD = "5";
    expect((await plan().expect(200)).body.draft).toEqual(before);
    const ledger = await db.$queryRaw<any[]>`SELECT status,error_code,cost_usd::float AS cost FROM labassist_student.learning_ai_usage WHERE status='FAILED' ORDER BY created_at`;
    expect(ledger.map((r) => r.error_code)).toEqual(["timeout", "bad-response"]);
    expect(ledger[0].cost).toBeGreaterThan(0.003);
    expect(ledger[1].cost).toBeCloseTo(0.0003);
  });

  it("discusses and edits the draft with revision checks", async () => {
    await plan("/draft/messages", "b", "post", { expectedRevision: 5, message: "Move firmware earlier" }).expect(409);
    behavior = (req) => planFor(req, "Firmware starts in week 2 now");
    const state = (await plan("/draft/messages", "b", "post", { expectedRevision: 0, message: "Move firmware earlier" }).expect(201)).body;
    const input = calls.at(-1)!.input;
    expect(input).toContain("TEAM MESSAGE (revise the current plan accordingly): Move firmware earlier");
    expect(input).toContain("[plan:");
    expect(input).toContain("Planner: Initial plan ready");
    expect(state.draft.revision).toBe(1);
    expect(state.draft.messages.map((m: any) => [m.role, m.author?.id ?? null])).toEqual([["ASSISTANT", null], ["MEMBER", ids.b], ["ASSISTANT", null]]);
    const t8 = state.draft.tasks.find((t: any) => t.key === "T8");
    const added = (await plan("/draft/tasks", "a", "post", { expectedRevision: 1, week: 5, title: "Rehearse the demo", category: "DEFENSE", dependsOn: ["T8"] }).expect(201)).body.draft;
    expect(added.tasks.find((t: any) => t.key === "T9")).toMatchObject({ week: 5, dependsOn: ["T8"] });
    await plan(`/draft/tasks/${t8.id}`, "a", "patch", { expectedRevision: 2, dependsOn: ["T9"] }).expect(400);
    await plan("/draft/tasks", "a", "post", { expectedRevision: 2, week: 9, title: "Out of window", category: "TESTING" }).expect(400);
    await plan("/draft/tasks", "a", "post", { expectedRevision: 2, week: 2, title: "Web dashboard", category: "WEB" }).expect(400);
    const edited = (await plan(`/draft/tasks/${t8.id}`, "b", "patch", { expectedRevision: 2, title: "Prepare defense slides", estimatedHours: 6 }).expect(200)).body.draft;
    expect(edited.tasks.find((t: any) => t.key === "T8")).toMatchObject({ title: "Prepare defense slides", estimatedHours: 6 });
    const removed = (await plan(`/draft/tasks/${t8.id}/remove`, "a", "post", { expectedRevision: 3 }).expect(201)).body.draft;
    expect(removed.tasks.find((t: any) => t.key === "T9").dependsOn).toEqual([]);
    const results = await Promise.all([plan("/draft", "a", "patch", { expectedRevision: 4, summary: "A" }), plan("/draft", "b", "patch", { expectedRevision: 4, summary: "B" })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("approves atomically for the whole team and requires two confirmations to replace", async () => {
    const revision = (await plan().expect(200)).body.draft.revision;
    const approvals = await Promise.all([plan("/draft/approve", "a", "post", { expectedRevision: revision }), plan("/draft/approve", "b", "post", { expectedRevision: revision })]);
    expect(approvals.map((r) => r.status).sort()).toEqual([201, 404]);
    const approver = approvals[0].status === 201 ? "a" : "b";
    const other = approver === "a" ? "b" : "a";
    const shared = (await plan("", other).expect(200)).body;
    expect(shared).toMatchObject({ draft: null, approved: { status: "APPROVED", approvedBy: { id: ids[approver] } } });
    expect(await learningInbox(other)).toContain("PLAN_APPROVED");
    expect(await learningInbox(approver)).not.toContain("PLAN_APPROVED");
    expect(await learningInbox("c")).toEqual([]);

    await plan("/draft/generate", "a", "post", {}).expect(201);
    const draft = (await plan().expect(200)).body.draft;
    expect((await plan("/draft/approve", "a", "post", { expectedRevision: draft.revision }).expect(409)).body.code).toBe("replace-confirmation-required");
    const { replaceToken } = (await plan("/draft/replace-confirmation", "a", "post", { expectedRevision: draft.revision }).expect(201)).body;
    await plan("/draft/approve", "a", "post", { expectedRevision: draft.revision, replaceToken: "wrong-token" }).expect(409);
    const replaced = (await plan("/draft/approve", "a", "post", { expectedRevision: draft.revision, replaceToken }).expect(201)).body;
    expect(replaced).toMatchObject({ draft: null, approved: { id: draft.id, approvedBy: { id: ids.a } } });
    expect(await learningInbox("b")).toContain("PLAN_REPLACED");
    const [count] = await db.$queryRaw<any[]>`SELECT count(*)::int AS n FROM labassist_student.learning_plans WHERE workspace_id=${ws}::uuid`;
    expect(count.n).toBe(1);
  });

  it("tracks progress with non-blocking warnings and reschedules only unfinished work", async () => {
    let approved = (await plan().expect(200)).body.approved;
    const byKey = (key: string) => approved.tasks.find((t: any) => t.key === key);
    approved = (await plan(`/tasks/${byKey("T3").id}/status`, "b", "patch", { status: "DONE" }).expect(200)).body.approved;
    expect(approved.warnings).toContainEqual({ taskKey: "T3", dependsOn: "T2", reason: "NOT_DONE" });
    approved = (await plan(`/tasks/${byKey("T1").id}/status`, "a", "patch", { status: "DONE" }).expect(200)).body.approved;
    expect(byKey("T1")).toMatchObject({ status: "DONE", completedBy: { id: ids.a } });
    behavior = () => ({ reason: "Team is behind", moves: [{ taskKey: "T1", toWeek: 4 }, { taskKey: "T2", toWeek: 3 }, { taskKey: "T99", toWeek: 3 }] });
    const proposed = (await plan("/reschedule", "b", "post", { expectedRevision: approved.revision }).expect(201)).body.approved;
    expect(proposed.reschedule).toMatchObject({ reason: "Team is behind", moves: [{ taskKey: "T2", fromWeek: 1, toWeek: 3 }], proposedBy: { id: ids.b } });
    expect(calls.at(-1)!.input).toContain("T1 week 1 DONE");
    const applied = (await plan("/reschedule/apply", "a", "post", { expectedRevision: proposed.revision }).expect(201)).body.approved;
    const after = (key: string) => applied.tasks.find((t: any) => t.key === key);
    expect([after("T1").week, after("T2").week, after("T3").week]).toEqual([1, 3, byKey("T3").week]);
    expect(after("T2").learningFocus).toBe(byKey("T2").learningFocus);
    expect(applied.reschedule).toBeNull();
    expect(await learningInbox("b")).toContain("PLAN_RESCHEDULED");
    await expect(db.$executeRaw`UPDATE labassist_student.learning_plan_tasks SET week_number=5 WHERE id=${after("T1").id}::uuid`).rejects.toThrow();
    await expect(db.$executeRaw`UPDATE labassist_student.learning_plan_tasks SET learning_focus='changed' WHERE id=${after("T2").id}::uuid`).rejects.toThrow();
    await plan("/reschedule/apply", "a", "post", { expectedRevision: applied.revision }).expect(409);
  });

  it("keeps retrieval bounded as project data grows", async () => {
    const long = "Long note about wiring the sensor harness. ".repeat(10);
    for (let i = 0; i < 50; i++)
      await db.$executeRaw`INSERT INTO labassist_student.project_bom_items(project_id,name,quantity_required,notes,created_by,updated_by) VALUES(${pid}::uuid,${"Part " + i},1,${long},${ids.a}::uuid,${ids.a}::uuid)`;
    const { chunks, truncated } = await app.get(LearningRetrievalService).retrieve(ws, "greenhouse");
    expect(truncated).toBe(true);
    expect(chunks.reduce((n: number, c: any) => n + c.title.length + c.text.length + 40, 0)).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
    expect(chunks[0].type).toBe("analysis");
  });
});
