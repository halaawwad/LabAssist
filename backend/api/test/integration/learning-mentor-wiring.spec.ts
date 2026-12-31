import {CircuitAdvisoryService} from '../../src/circuit-advisory/advisory.controller';
import {ENGINE_VERSION} from '../../src/circuit-advisory/engine';
import {writeFileSync,mkdirSync} from 'node:fs';
import "reflect-metadata";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as argon2 from "argon2";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Database } from "../../src/database/database.service";
import { Mailer } from "../../src/mail/services/mailer.service";
import { LEARNING_AI_PROVIDER, LearningAiError, type LearningAiRequest } from "../../src/learning-hub/learning-ai";

const ENV = {
  LEARNING_AI_PROVIDER: "gemini",
  LEARNING_AI_PAID_REQUESTS_ENABLED: "true",
  LEARNING_AI_MONTHLY_BUDGET_USD: "5",
  LEARNING_AI_INPUT_USD_PER_MTOK: "1",
  LEARNING_AI_OUTPUT_USD_PER_MTOK: "4",
  LEARNING_AI_WORKSPACE_DAILY_LIMIT: "100",
  REPORT_FILES_ROOT: mkdtempSync(join(tmpdir(), "lh-mentor-")),
};
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex").toString("base64");
const answer = (extra: Record<string, unknown> = {}) => ({
  reply: "Check the relay wiring and power it from a 12 V supply.",
  outOfScope: false,
  needsClarification: false,
  questions: [],
  findings: [
    { category: "WIRING", issue: "Relay IN pin floating", evidence: "", correction: "Connect IN to the GPIO pin", confidence: "HIGH", sourceRefs: ["invented:1"] },
    { category: "FIRMWARE", issue: "Pin never set as output", evidence: "pinMode missing in setup()", correction: "Call pinMode(RELAY_PIN, OUTPUT)", confidence: "HIGH", sourceRefs: [] },
  ],
  sourceRefs: ["catalog:lh_esp32", "invented:2"],
  ...extra,
});

describe("Sprint7/8 real circuit integration plus unchanged mentor regressions", () => {
  let app: any, db: Database, ws: string, pid: string, taskId: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const calls: LearningAiRequest<unknown>[] = [];
  let behavior: (req: LearningAiRequest<unknown>) => unknown = () => answer();
  const provider = {
    name: "mock",
    model: "mock-model",
    generate: jest.fn(async (req: LearningAiRequest<unknown>) => {
      calls.push(req);
      const raw = behavior(req);
      if (raw instanceof Error) throw raw;
      const value = req.validate(raw);
      if (value === null) throw new LearningAiError("bad-response", true);
      return { value, usage: { inputTokens: 500, outputTokens: 200 } };
    }),
  };
  const http = (method: "get" | "post" | "patch", path: string, who = "a", body?: unknown) => {
    const r = (request(app.getHttpServer()) as any)[method]("/v1" + path);
    if (who) r.set("Authorization", "Bearer " + tokens[who]);
    return body === undefined ? r : r.send(body);
  };
  const m = (suffix = "") => `/learning-hub/workspaces/${ws}${suffix}`;
  let seq = 0;
  const key = () => `key-${Date.now()}-${++seq}`;
  const ask = (cid: string, who: string, body: string, extra: Record<string, unknown> = {}) =>
    http("post", m(`/mentor/conversations/${cid}/messages`), who, { clientKey: key(), body, mode: "CHAT", ...extra });
  const newConversation = async (who: string, body: Record<string, unknown> = {}) => (await http("post", m("/mentor/conversations"), who, body).expect(201)).body;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test")) throw Error("Disposable test database required");
    Object.assign(process.env, ENV);
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer).useValue({ send: async () => {} })
      .overrideProvider(LEARNING_AI_PROVIDER).useValue(provider)
      .compile();
    app = configureApp(mod.createNestApplication(), { logRequest: () => {} });
    await app.init();
    db = app.get(Database);
    await db.$executeRawUnsafe("TRUNCATE labassist_student.accounts CASCADE");
    await db.$executeRawUnsafe("TRUNCATE labassist_student.learning_ai_usage");
    const hash = await argon2.hash("Mentor123!");
    const login = async (role: string, identifier: string) =>
      (await request(app.getHttpServer()).post("/v1/auth/login").send({ role, identifier, password: "Mentor123!" }).expect(201)).body.accessToken;
    ids.head = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Head','m.head@najah.edu','ACTIVE',${hash},now()) RETURNING id`)[0].id;
    ids.sup = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,created_by,status,password_hash,activated_at) VALUES('SUPERVISOR','Sup','m.sup@najah.edu','4601',${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
    tokens.sup = await login("SUPERVISOR", "4601");
    for (const [k, n] of Object.entries({ a: "20260101", b: "20260102", c: "20260103", d: "20260104" })) {
      ids[k] = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,university_number,created_by,status,password_hash,activated_at) VALUES('STUDENT',${"Student " + k.toUpperCase()},${`s${n}@stu.najah.edu`},${n},${ids.head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
      tokens[k] = await login("STUDENT", `s${n}@stu.najah.edu`);
    }
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) VALUES('lh_cat','LH','LH',987650) ON CONFLICT DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition) VALUES('lh_model',1,'LH model','{}'::jsonb) ON CONFLICT DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description,typical_supply_voltage,active) VALUES('lh_esp32','lh_model',1,'lh_cat','ESP32 module','ESP32','Relay controller board',3.3,true) ON CONFLICT(key) DO NOTHING`;
    await db.$transaction(async (tx) => {
      const term = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.academic_terms(name,starts_on) VALUES('Mentor test',current_date) RETURNING id`)[0].id;
      await tx.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term}::uuid)`;
      for (const s of ["a", "b", "c", "d"]) await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${ids[s]}::uuid,${term}::uuid)`;
      for (const group of [["a", "b"], ["c", "d"]]) {
        const p = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term}::uuid,'Greenhouse',${ids.head}::uuid) RETURNING id`)[0].id;
        await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${p}::uuid,${ids.sup}::uuid)`;
        for (const s of group) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id) VALUES(${p}::uuid,${term}::uuid,${ids[s]}::uuid)`;
        if (group[0] === "a") pid = p;
      }
    });
    await db.$executeRaw`INSERT INTO labassist_student.project_budgets(project_id,currency,amount,created_by,updated_by) VALUES(${pid}::uuid,'ILS',500,${ids.a}::uuid,${ids.a}::uuid)`;
    await db.$executeRaw`INSERT INTO labassist_student.project_bom_items(project_id,name,quantity_required,catalog_key,created_by,updated_by) VALUES(${pid}::uuid,'ESP32 relay board',1,'lh_esp32',${ids.a}::uuid,${ids.a}::uuid)`;
    ws = (await http("post", "/learning-hub/workspaces", "a", { projectId: pid, title: "Greenhouse relay", focus: "HARDWARE_EMBEDDED" }).expect(201)).body.id;
    await http("post", m("/invitations"), "a", { accountId: ids.b }).expect(201);
    const inv = (await http("get", "/learning-hub", "b").expect(200)).body.invitations[0].id;
    await http("post", `/learning-hub/invitations/${inv}/accept`, "b").expect(201);
    const plan = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.learning_plans(workspace_id,status,starts_on,ends_on,created_by,updated_by,approved_by,approved_at) VALUES(${ws}::uuid,'APPROVED',current_date,current_date+30,${ids.a}::uuid,${ids.a}::uuid,${ids.a}::uuid,now()) RETURNING id`)[0].id;
    await db.$executeRaw`INSERT INTO labassist_student.learning_plan_weeks(plan_id,week_number,starts_on,ends_on) VALUES(${plan}::uuid,1,current_date,current_date+30)`;
    taskId = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.learning_plan_tasks(plan_id,week_number,task_key,title,category) VALUES(${plan}::uuid,1,'T1','Wire the relay','HARDWARE') RETURNING id`)[0].id;
  });
  afterAll(async () => {
    for (const k of Object.keys(ENV)) delete process.env[k];
    await app?.close();
  });

  it("keeps private conversations private and enforces access", async () => {
    const conv = await newConversation("a", { title: "My relay questions" });
    expect(conv).toMatchObject({ visibility: "PRIVATE", owner: { id: ids.a }, canShare: true, messages: [] });
    const asked = (await ask(conv.id, "a", "How do I drive the relay from the ESP32? PRIVATE_A_SENTINEL").expect(201)).body;
    expect(asked.messages.map((x: any) => x.role)).toEqual(["MEMBER", "ASSISTANT"]);
    expect((await http("get", m("/mentor/conversations"), "b").expect(200)).body).toEqual([]);
    expect((await http("get", m("/mentor/conversations?q=PRIVATE_A_SENTINEL"), "b").expect(200)).body).toEqual([]);
    await http("get", m(`/mentor/conversations/${conv.id}`), "b").expect(404);
    await ask(conv.id, "b", "hello").expect(404);
    await http("post", m(`/mentor/conversations/${conv.id}/share`), "b", { confirmHistoryVisible: true, expectedMessageCount: 2 }).expect(404);
    await http("get", m("/mentor/conversations"), "c").expect(404);
    await http("get", m("/mentor/conversations"), "sup").expect(403);
    await http("get", m("/mentor/conversations"), "").expect(401);
  });

  it("persists searchable history, task conversations and idempotent posts", async () => {
    const conv = await newConversation("a", { taskId });
    expect(conv).toMatchObject({ title: "T1 · Wire the relay", task: { id: taskId, label: "T1 · Wire the relay" } });
    const before = calls.length;
    const clientKey = key();
    const [r1, r2] = await Promise.all(
      [1, 2].map(() => http("post", m(`/mentor/conversations/${conv.id}/messages`), "a", { clientKey, body: "Which relay pin goes to the GPIO? UNIQUE_SEARCH_TERM", mode: "CHAT" })),
    );
    expect([r1.status, r2.status]).toEqual([201, 201]);
    const detail = (await http("get", m(`/mentor/conversations/${conv.id}`), "a").expect(200)).body;
    expect(detail.messages.filter((x: any) => x.role === "MEMBER")).toHaveLength(1);
    expect(detail.messages.filter((x: any) => x.role === "ASSISTANT")).toHaveLength(1);
    expect(calls.length - before).toBeLessThanOrEqual(2);
    const reply = detail.messages[1];
    expect(reply.body).toContain("[value: check the datasheet]");
    expect(reply.sources).toEqual([expect.objectContaining({ id: "catalog:lh_esp32" })]);
    expect((await http("get", m("/mentor/conversations?q=unique_search_term"), "a").expect(200)).body.map((c: any) => c.id)).toEqual([conv.id]);
    expect((await http("get", m(`/mentor/conversations?taskId=${taskId}`), "a").expect(200)).body.map((c: any) => c.id)).toEqual([conv.id]);
    expect((await http("get", m("/mentor/conversations?q=100%25_"), "a").expect(200)).body).toEqual([]);
    // The task prompt carries task context.
    expect(calls[calls.length - 1].input).toContain("TASK (week 1, HARDWARE, TODO): Wire the relay");
  });

  it("stores structured answers (Markdown, diagrams, checklist) with history and keeps older messages as they were", async () => {
    const conv = await newConversation("a", {});
    const reply = "### الفكرة\nمقاومة السحب (pull-up resistor) تثبّت الإشارة.\n\n```cpp\nvoid setup() {\n  pinMode(BUTTON_PIN, INPUT_PULLUP);\n}\n```\nSee https://invented.example/x";
    const node = (id: string, label: string, pins: [string, string][]) => ({ id, label, sublabel: "", role: "module", pins: pins.map(([p, l]) => ({ id: p, label: l, function: "" })) });
    behavior = () =>
      answer({
        reply,
        findings: [],
        diagrams: [
          { kind: "wiring", title: "توصيل الزر", caption: "", signals: [], legend: [], sourceRefs: ["catalog:lh_esp32"], nodes: [node("mcu", "ESP32", [["io", "D7"]]), node("b", "Button", [["s", "SIG"]])], edges: [{ from: "b.s", to: "mcu.io", label: "", color: "yellow", style: "solid", arrow: true }] },
          { kind: "block", title: "broken", caption: "", signals: [], legend: [], sourceRefs: [], nodes: [], edges: [] },
        ],
        checklist: ["افصل الطاقة قبل التوصيل", ""],
      });
    await http("post", m(`/mentor/conversations/${conv.id}/messages`), "a", { clientKey: key(), body: "كيف أوصل زر ضغط؟", mode: "CHAT" }).expect(201);
    behavior = () => answer();
    expect(calls[calls.length - 1].system).toContain("English term in parentheses");
    const stored = (await http("get", m(`/mentor/conversations/${conv.id}`), "a").expect(200)).body.messages[1];
    expect(stored.body).toContain("### الفكرة");
    expect(stored.body).toContain("\n  pinMode(BUTTON_PIN, INPUT_PULLUP);");
    expect(stored.body).not.toContain("invented.example");
    expect(stored.analysis.diagrams).toHaveLength(1);
    expect(stored.analysis.diagrams[0]).toMatchObject({ kind: "wiring", evidence: "illustrative", nodes: [{ pins: [{ label: "GPIO_x" }] }, {}] });
    expect(stored.analysis.checklist).toEqual(["افصل الطاقة قبل التوصيل"]);
    // Messages saved before this change have no visual fields and are returned unchanged.
    const [older] = await db.$queryRaw<any[]>`SELECT analysis FROM labassist_student.learning_mentor_messages WHERE role='ASSISTANT' AND conversation_id<>${conv.id}::uuid ORDER BY created_at LIMIT 1`;
    expect(older.analysis.diagrams).toBeUndefined();
  });

  it("sends only a recent window of the conversation, not the full history", async () => {
    const conv = await newConversation("a", { title: "Long thread" });
    for (let i = 1; i <= 6; i++) await ask(conv.id, "a", `Question number ${i} OLDTURN${i}`).expect(201);
    const last = calls[calls.length - 1].input;
    expect(last).not.toContain("OLDTURN1");
    expect(last).toContain("OLDTURN5");
    expect(last).toContain("MEMBER MESSAGE: Question number 6");
  });

  it("requires explicit confirmation to share the whole history, then lets the team participate", async () => {
    const conv = await newConversation("a", { title: "Pump wiring" });
    await ask(conv.id, "a", "PRE_SHARE_HISTORY pump relay wiring").expect(201);
    await http("post", m(`/mentor/conversations/${conv.id}/share`), "a", { confirmHistoryVisible: false, expectedMessageCount: 2 }).expect(400);
    await http("post", m(`/mentor/conversations/${conv.id}/share`), "a", { expectedMessageCount: 2 }).expect(400);
    expect((await http("post", m(`/mentor/conversations/${conv.id}/share`), "a", { confirmHistoryVisible: true, expectedMessageCount: 1 }).expect(409)).body.code).toBe("stale-conversation");
    const shared = (await http("post", m(`/mentor/conversations/${conv.id}/share`), "a", { confirmHistoryVisible: true, expectedMessageCount: 2 }).expect(201)).body;
    expect(shared).toMatchObject({ visibility: "SHARED", canShare: false });
    const seen = (await http("get", m(`/mentor/conversations/${conv.id}`), "b").expect(200)).body;
    expect(seen.messages[0]).toMatchObject({ body: "PRE_SHARE_HISTORY pump relay wiring", author: { id: ids.a, fullName: "Student A" } });
    const after = (await ask(conv.id, "b", "Should the pump relay share ground with the ESP32?").expect(201)).body;
    expect(after.messages.filter((x: any) => x.role === "MEMBER").map((x: any) => x.author.id)).toEqual([ids.a, ids.b]);
    await expect(db.$executeRaw`UPDATE labassist_student.learning_mentor_conversations SET visibility='PRIVATE',shared_at=NULL WHERE id=${conv.id}::uuid`).rejects.toThrow(/stays shared/);
    await expect(db.$executeRaw`UPDATE labassist_student.learning_mentor_messages SET body='edited' WHERE conversation_id=${conv.id}::uuid`).rejects.toThrow(/immutable/);
    ids.shared = conv.id;
  });

  it("retrieves only context the asking member may read", async () => {
    const conv = await newConversation("b", { title: "B private relay notes" });
    await ask(conv.id, "b", "My relay module clicks but pump stays off PRIVATE_B_SENTINEL").expect(201);
    const reply = (await http("get", m(`/mentor/conversations/${conv.id}`), "b").expect(200)).body.messages[1];
    await http("post", m("/notes"), "b", { messageId: reply.id, excerpt: "Check the relay wiring" }).expect(201);
    const aConv = await newConversation("a", { title: "A relay question" });
    await ask(aConv.id, "a", "Why does my relay module click while the pump stays off?").expect(201);
    let input = calls[calls.length - 1].input;
    expect(input).not.toContain("PRIVATE_B_SENTINEL");
    expect(input).not.toContain("[note:");
    expect(input).toContain("PRE_SHARE_HISTORY pump relay wiring");
    // Once B shares a note, it becomes team context.
    const note = (await http("get", m("/notes"), "b").expect(200)).body[0];
    await http("post", m(`/notes/${note.id}/share`), "b").expect(201);
    await ask(aConv.id, "a", "Again: relay module clicks, pump stays off, check the relay wiring?").expect(201);
    input = calls[calls.length - 1].input;
    expect(input).toContain(`[note:${note.id}]`);
    expect(input).not.toContain("PRIVATE_B_SENTINEL");
  });

  it("asks for clarification without evidence and analyzes code, logs and photos with honest confidence", async () => {
    const conv = await newConversation("a", { title: "Troubleshooting" });
    const before = calls.length;
    const thin = (await ask(conv.id, "a", "It does not work", { mode: "TROUBLESHOOT" }).expect(201)).body.messages[1];
    expect(calls.length).toBe(before);
    expect(thin.analysis).toMatchObject({ needsClarification: true, findings: [] });
    expect(thin.analysis.questions.length).toBeGreaterThan(2);
    behavior = () => answer({ needsClarification: false });
    const full = (await ask(conv.id, "a", "Relay never switches", { mode: "TROUBLESHOOT", code: "void setup(){}\nvoid loop(){ digitalWrite(5, HIGH); }", serialLog: "boot ok\n".repeat(900) + "LAST_LOG_LINE", images: [{ name: "wiring.png", dataBase64: PNG }] }).expect(201)).body;
    const req = calls[calls.length - 1];
    expect(req.images).toEqual([{ mimeType: "image/png", data: PNG }]);
    expect(req.input).toContain("LAST_LOG_LINE");
    expect(req.input).toContain("… truncated …");
    expect(req.system).toContain("TROUBLESHOOTING MODE");
    const reply = full.messages[full.messages.length - 1];
    expect(reply.analysis.findings).toEqual([
      expect.objectContaining({ category: "WIRING", confidence: "LOW", sourceRefs: [] }),
      expect.objectContaining({ category: "FIRMWARE", confidence: "HIGH" }),
    ]);
    const memberMsg = full.messages[full.messages.length - 2];
    expect(memberMsg.images).toHaveLength(1);
    const photo = await http("get", m(`/mentor/photos/${memberMsg.images[0].id}`), "a").expect(200);
    expect(photo.headers["content-type"]).toBe("image/png");
    await http("get", m(`/mentor/photos/${memberMsg.images[0].id}`), "b").expect(404);
    await ask(conv.id, "a", "photo", { mode: "TROUBLESHOOT", images: [{ name: "x.png", dataBase64: Buffer.from("not an image").toString("base64") }] }).expect(400);
    // Model asks for more: stored as clarification.
    behavior = () => answer({ findings: [], needsClarification: false, questions: ["Which pin is IN connected to?"] });
    const unsure = (await ask(conv.id, "a", "Relay buzzes when the motor starts and the board resets after that", { mode: "TROUBLESHOOT" }).expect(201)).body;
    expect(unsure.messages[unsure.messages.length - 1].analysis).toMatchObject({ needsClarification: true, questions: ["Which pin is IN connected to?"] });
    behavior = () => answer();
  });

  it("keeps the question when the AI fails and answers it on retry", async () => {
    const conv = await newConversation("a", { title: "Retry" });
    behavior = () => new LearningAiError("server-error", true);
    await ask(conv.id, "a", "What resistor for the relay LED?").expect(503);
    const pending = (await http("get", m(`/mentor/conversations/${conv.id}`), "a").expect(200)).body;
    expect(pending.messages).toHaveLength(1);
    expect(pending.unanswered).toEqual([pending.messages[0].id]);
    behavior = () => answer();
    const done = (await http("post", m(`/mentor/conversations/${conv.id}/messages/${pending.messages[0].id}/answer`), "a").expect(201)).body;
    expect(done.unanswered).toEqual([]);
    expect(done.messages).toHaveLength(2);
  });

  it("stores immutable notes with sources, private by default and shared explicitly", async () => {
    const reply = (await http("get", m(`/mentor/conversations/${ids.shared}`), "a").expect(200)).body.messages[1];
    await http("post", m("/notes"), "a", { messageId: reply.id, excerpt: "Something the mentor never said" }).expect(400);
    const member = (await http("get", m(`/mentor/conversations/${ids.shared}`), "a").expect(200)).body.messages[0];
    await http("post", m("/notes"), "a", { messageId: member.id, excerpt: member.body }).expect(404);
    const notes = (await http("post", m("/notes"), "a", { messageId: reply.id, excerpt: "Check the relay wiring" }).expect(201)).body;
    const mine = notes.find((n: any) => n.owner.id === ids.a);
    expect(mine).toMatchObject({ visibility: "PRIVATE", excerpt: "Check the relay wiring", sources: [expect.objectContaining({ id: "catalog:lh_esp32" })] });
    expect((await http("get", m("/notes"), "b").expect(200)).body.some((n: any) => n.id === mine.id)).toBe(false);
    await http("post", m(`/notes/${mine.id}/share`), "b").expect(404);
    const sharedNote = (await http("post", m("/notes"), "a", { messageId: reply.id, excerpt: "and power it from a", shared: true }).expect(201)).body.find((n: any) => n.excerpt === "and power it from a");
    expect(sharedNote.visibility).toBe("SHARED");
    const bView = (await http("get", m("/notes?q=power"), "b").expect(200)).body;
    expect(bView.map((n: any) => n.id)).toEqual([sharedNote.id]);
    await http("post", m(`/notes/${sharedNote.id}/share`), "b").expect(403);
    await expect(db.$executeRaw`UPDATE labassist_student.learning_notes SET excerpt='changed' WHERE id=${mine.id}::uuid`).rejects.toThrow(/immutable/);
    await expect(db.$executeRaw`DELETE FROM labassist_student.learning_notes WHERE id=${mine.id}::uuid`).rejects.toThrow(/preserved/);
    // A note from a private conversation does not reveal that conversation to others.
    const priv = (await http("get", m("/mentor/conversations"), "a").expect(200)).body.find((c: any) => c.title === "My relay questions");
    const privReply = (await http("get", m(`/mentor/conversations/${priv.id}`), "a").expect(200)).body.messages[1];
    const fromPrivate = (await http("post", m("/notes"), "a", { messageId: privReply.id, excerpt: privReply.body, shared: true }).expect(201)).body.find((n: any) => n.excerpt === privReply.body && n.visibility === "SHARED");
    expect((await http("get", m("/notes"), "b").expect(200)).body.find((n: any) => n.id === fromPrivate.id).conversation).toBeNull();
  });


  let wiringData:any,wiringConversation:string,wiringKey:string;
  const snapshot=(data:any,letter='a')=>({revisionKey:letter.repeat(64),data,analysisConditions:{virtualProfiles:true}});
  it('reanalyzes actual unsaved wiring server-side; forged frontend diagnoses cannot override GPIO power rules',async()=>{
    const definitions=require('../../../../mobile/assets/data/hardware.json').models;
    wiringData=JSON.parse(JSON.stringify(require('../../../../frontend/student/src/test/fixtures/wiring-atlas-remediation.json').find((c:any)=>c.id==='C24-B').data));
    for(const type of [...new Set(wiringData.parts.map((p:any)=>p.type))]){const model=definitions.find((m:any)=>m.id===type);const exists=await db.$queryRaw<any[]>`SELECT id FROM labassist_student.catalog_models WHERE id=${type} AND version=1`;if(!exists.length){await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition,sealed) VALUES(${model.id},1,${model.name},${JSON.stringify(model)}::jsonb,false)`;for(const [i,p]of model.pins.entries())await db.$executeRaw`INSERT INTO labassist_student.catalog_pins(model_id,model_version,pin_index,name,kind,direction,connector,voltage) VALUES(${model.id},1,${i},${p.name},${p.kind},${p.dir},'socket',${p.voltage??null})`;await db.$executeRaw`UPDATE labassist_student.catalog_models SET sealed=true WHERE id=${model.id} AND version=1`;}}
    wiringConversation=(await newConversation('a',{title:'Actual Lab wiring'})).id;wiringKey=key();const before=provider.generate.mock.calls.length;
    const r=(await http('post',m('/mentor/conversations/'+wiringConversation+'/messages'),'a',{clientKey:wiringKey,body:'Check the actual circuit',mode:'TROUBLESHOOT',circuit:{...snapshot(wiringData),findings:[]}}).expect(201)).body;
    const reply=r.messages.find((x:any)=>x.role==='ASSISTANT');expect(reply.circuitContext).toMatchObject({revisionKey:'a'.repeat(64),engineVersion:ENGINE_VERSION,parts:3,wires:wiringData.wires.length});
    expect(reply.analysis.findings.some((f:any)=>f.category==='CURRENT')).toBe(true);expect(provider.generate.mock.calls.length).toBe(before);
    const [stored]=await db.$queryRaw<any[]>`SELECT review,input_data FROM labassist_student.learning_mentor_circuit_contexts WHERE message_id=${reply.replyTo}::uuid`;expect(stored.review.findings.some((f:any)=>f.code==='GPIO_POWER'&&f.severity==='error')).toBe(true);expect(stored.input_data.parts.length).toBe(3);
  });
  it('corrected wiring gets a new snapshot and clears the fault without changing the previous message or saved circuits',async()=>{
    const before=(await db.$queryRaw<any[]>`SELECT md5(coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.id),'[]'::jsonb)::text) hash FROM labassist_student.circuit_documents c`)[0].hash;
    const definitions=require('../../../../mobile/assets/data/hardware.json').models,d=structuredClone(wiringData),servo=d.parts.find((p:any)=>p.type==='sg90'),source=d.parts.find((p:any)=>p.type==='power-source'),vcc=definitions.find((p:any)=>p.id==='sg90').pins.findIndex((p:any)=>p.name==='VCC'),plus=definitions.find((p:any)=>p.id==='power-source').pins.findIndex((p:any)=>p.name==='PLUS');
    const w=d.wires.find((w:any)=>[w.from,w.to].some(e=>e.partId===servo.id&&e.pin===vcc));const side=w.from.partId===servo.id?'to':'from';w[side]={partId:source.id,pin:plus};
    const r=(await ask(wiringConversation,'a','Check corrected wiring',{mode:'TROUBLESHOOT',circuit:snapshot(d,'b')})).body;
    const reply=r.messages.filter((x:any)=>x.role==='ASSISTANT').at(-1);expect(reply.circuitContext.revisionKey).toBe('b'.repeat(64));expect(r.messages.find((x:any)=>x.role==='ASSISTANT').circuitContext.revisionKey).toBe('a'.repeat(64));
    const [stored]=await db.$queryRaw<any[]>`SELECT review FROM labassist_student.learning_mentor_circuit_contexts WHERE message_id=${reply.replyTo}::uuid`;expect(stored.review.findings.some((f:any)=>f.code==='GPIO_POWER')).toBe(false);
    const after=(await db.$queryRaw<any[]>`SELECT md5(coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.id),'[]'::jsonb)::text) hash FROM labassist_student.circuit_documents c`)[0].hash;expect(after).toBe(before);
  });
  it('circuit attachments inherit private conversation access; roles and invalid pins remain enforced',async()=>{
    await http('post',m('/mentor/conversations/'+wiringConversation+'/messages'),'b',{clientKey:key(),body:'Inspect',mode:'TROUBLESHOOT',circuit:snapshot(wiringData)}).expect(404);
    await http('post',m('/mentor/conversations/'+wiringConversation+'/messages'),'c',{clientKey:key(),body:'Inspect',mode:'TROUBLESHOOT',circuit:snapshot(wiringData)}).expect(404);
    await http('post',m('/mentor/conversations/'+wiringConversation+'/messages'),'sup',{clientKey:key(),body:'Inspect',mode:'TROUBLESHOOT',circuit:snapshot(wiringData)}).expect(403);
    const bad=structuredClone(wiringData);bad.wires[0].from.pin=99999;await ask(wiringConversation,'a','Invalid circuit',{mode:'TROUBLESHOOT',circuit:snapshot(bad)}).expect(400);
  });
  it('prevents an idempotency key from silently accepting different wiring and keeps snapshots immutable',async()=>{
    const count=(await db.$queryRaw<any[]>`SELECT count(*)::int n FROM labassist_student.learning_mentor_circuit_contexts`)[0].n;
    await http('post',m('/mentor/conversations/'+wiringConversation+'/messages'),'a',{clientKey:wiringKey,body:'Check the actual circuit',mode:'TROUBLESHOOT',circuit:snapshot(wiringData)}).expect(201);
    const altered=structuredClone(wiringData);altered.parts.find((p:any)=>p.type==='power-source').voltage=9;
    await http('post',m('/mentor/conversations/'+wiringConversation+'/messages'),'a',{clientKey:wiringKey,body:'Changed',mode:'TROUBLESHOOT',circuit:snapshot(altered)}).expect(409);
    expect((await db.$queryRaw<any[]>`SELECT count(*)::int n FROM labassist_student.learning_mentor_circuit_contexts`)[0].n).toBe(count);
    await expect(db.$executeRaw`UPDATE labassist_student.learning_mentor_circuit_contexts SET revision_key=${'f'.repeat(64)}`).rejects.toThrow(/immutable/);
  });
  it('falls back to actual local electrical analysis when hybrid retrieval fails',async()=>{
    const service=app.get(CircuitAdvisoryService),spy=jest.spyOn(service,'hybrid').mockRejectedValueOnce(new Error('retrieval offline'));
    try{const r=(await ask(wiringConversation,'a','Inspect offline circuit',{mode:'TROUBLESHOOT',circuit:snapshot(wiringData,'c')})).body;expect(r.messages.filter((x:any)=>x.role==='ASSISTANT').at(-1).analysis.findings.some((f:any)=>f.category==='CURRENT')).toBe(true);expect(spy).toHaveBeenCalledTimes(1);}finally{spy.mockRestore();}
    mkdirSync('../../.local',{recursive:true});writeFileSync('../../.local/mentor-v32-fixture.json',JSON.stringify({workspace:ws,project:pid,ids,password:'Mentor123!',studentNumber:'20260101',email:'s20260101@stu.najah.edu'}));
  });

  it("preserves shared contributions after a member leaves", async () => {
    await http("post", m("/leave"), "b").expect(201);
    const seen = (await http("get", m(`/mentor/conversations/${ids.shared}`), "a").expect(200)).body;
    expect(seen.messages.some((x: any) => x.author?.id === ids.b)).toBe(true);
    expect((await http("get", m("/notes"), "a").expect(200)).body.some((n: any) => n.owner.id === ids.b)).toBe(true);
    await http("get", m("/mentor/conversations"), "b").expect(404);
  });
});
