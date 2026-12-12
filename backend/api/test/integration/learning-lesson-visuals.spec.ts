import "reflect-metadata";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as argon2 from "argon2";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Database } from "../../src/database/database.service";
import { Mailer } from "../../src/mail/services/mailer.service";
import { LEARNING_AI_PROVIDER, LearningAiError, type LearningAiRequest } from "../../src/learning-hub/learning-ai";
import { topicKey } from "../../src/learning-hub/lesson-rules";

/** Sprint 8 acceptance feedback: topic-focused visual lessons, persisted once, shared and permission-checked (mocked AI). */
const AI_ENV = {
  LEARNING_AI_PROVIDER: "gemini",
  LEARNING_AI_PAID_REQUESTS_ENABLED: "true",
  LEARNING_AI_MONTHLY_BUDGET_USD: "5",
  LEARNING_AI_INPUT_USD_PER_MTOK: "1",
  LEARNING_AI_OUTPUT_USD_PER_MTOK: "4",
  LEARNING_AI_WORKSPACE_DAILY_LIMIT: "50",
  LEARNING_AI_DAILY_LIMIT_ENABLED: "true",
};
const plan = (req: LearningAiRequest<unknown>) => {
  const n = Number(/N=(\d+)/.exec(req.input)![1]);
  const t = (key: string, week: number, category: string, extra = {}) => ({
    key, week, title: `${category} work ${key}`, description: "", category, dependsOn: [], estimatedHours: 4, learningFocus: "", sourceRefs: [], ...extra,
  });
  return {
    summary: "Greenhouse plan",
    reply: "Plan ready",
    weeks: [{ week: 1, goal: "Wire the controller", milestone: "Controller wired" }],
    tasks: [
      t("T1", 1, "HARDWARE", { title: "Wire the ESP32 module", learningFocus: "GPIO basics", sourceRefs: ["catalog:lv_esp32"] }),
      t("T2", n, "DOCUMENTATION", { title: "Write the report" }),
      t("T3", Math.min(2, n), "TESTING", { learningFocus: "Multimeter checks, probe placement, and probe variation" }),
      t("T4", Math.min(3, n), "DEBUGGING"),
      t("T5", n, "DEFENSE"),
    ],
  };
};
const node = (id: string, label: string, role: string, pins: [string, string][]) => ({ id, label, sublabel: "", role, pins: pins.map(([pid, l]) => ({ id: pid, label: l, function: "" })) });
const lesson = () => ({
  overview: "Wire the module. See https://invented.example/wiring for more.",
  sections: [{ kind: "WIRING", heading: "Connections", body: "Connect the sensor output to the controller.", code: "", sourceRefs: ["catalog:lv_esp32", "invented:1"] }],
  keyPoints: ["Ground first"],
  pins: [{ pin: "GPIO4", function: "Digital input", sourceRefs: ["guide:lv_esp32:pins"] }],
  wiring: { rows: [{ from: "Sensor OUT", to: "ESP32 GPIO4", wire: "yellow", note: "" }], sourceRefs: ["guide:lv_esp32:pins"] },
  steps: ["Connect GND first"],
  testCode: { language: "cpp", code: "Serial.println(digitalRead(SENSOR_PIN));", expectedOutput: "0 or 1" },
  mistakes: ["Forgetting a common ground"],
  safety: [],
  checklist: ["GND connected"],
  checks: [{ question: "Which wire is ground?", options: ["Red", "Black"], answer: 1, explanation: "Black is ground." }],
  resources: ["datasheet:lv_esp32:1"],
  diagrams: [
    {
      kind: "wiring", title: "Verified data line", caption: "", signals: [], legend: [{ color: "yellow", label: "Signal" }], sourceRefs: ["guide:lv_esp32:pins"],
      nodes: [node("mcu", "ESP32", "controller", [["io", "GPIO4"]]), node("s", "Sensor", "sensor", [["out", "OUT"]])],
      edges: [{ from: "s.out", to: "mcu.io", label: "data", color: "yellow", style: "solid", arrow: true }],
    },
    {
      kind: "wiring", title: "Guessed relay line", caption: "", signals: [], legend: [], sourceRefs: [],
      nodes: [node("mcu", "ESP32", "controller", [["io", "D7"]]), node("r", "Relay", "actuator", [["in", "IN"]])],
      edges: [{ from: "mcu.io", to: "r.in", label: "D7", color: "orange", style: "solid", arrow: true }],
    },
  ],
});

describe("Sprint 8 visual lessons: focus, persistence, caching, permissions", () => {
  let app: any, db: Database, ws: string;
  const tokens: Record<string, string> = {};
  const calls: LearningAiRequest<unknown>[] = [];
  let delay = 0;
  let behavior: (req: LearningAiRequest<unknown>) => unknown = (req) => (req.schemaName === "topic_lesson" ? lesson() : plan(req));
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
  const http = (method: "get" | "post", path: string, who = "a") => {
    const r = (request(app.getHttpServer()) as any)[method]("/v1" + path);
    if (who) r.set("Authorization", "Bearer " + tokens[who]);
    return method === "post" ? r.send({}) : r;
  };
  const base = () => `/learning-hub/workspaces/${ws}`;
  const lessonCalls = () => calls.filter((c) => c.schemaName === "topic_lesson");
  const topicsOf = async (key: string, who = "a") => {
    const t = (await http("get", `${base()}/plan`, who).expect(200)).body.approved.tasks.find((x: any) => x.key === key);
    return { task: t, topics: (await http("get", `${base()}/plan/tasks/${t.id}/topics`, who).expect(200)).body.topics as any[] };
  };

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
    const hash = await argon2.hash("LessonVis123!");
    const login = async (role: string, identifier: string) =>
      (await request(app.getHttpServer()).post("/v1/auth/login").send({ role, identifier, password: "LessonVis123!" }).expect(201)).body.accessToken;
    const head = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Head','lv.head@najah.edu','ACTIVE',${hash},now()) RETURNING id`)[0].id;
    const sup = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,created_by,status,password_hash,activated_at) VALUES('SUPERVISOR','Sup','lv.sup@najah.edu','4501',${head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
    tokens.sup = await login("SUPERVISOR", "4501");
    const ids: Record<string, string> = {};
    for (const [k, n] of Object.entries({ a: "20269001", b: "20269002", c: "20269003", d: "20269004" })) {
      ids[k] = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.accounts(role,full_name,email,university_number,created_by,status,password_hash,activated_at) VALUES('STUDENT',${"Student " + k},${`s${n}@stu.najah.edu`},${n},${head}::uuid,'ACTIVE',${hash},now()) RETURNING id`)[0].id;
      tokens[k] = await login("STUDENT", `s${n}@stu.najah.edu`);
    }
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) VALUES('lv_cat','LV visual test','LV visual test',987661) ON CONFLICT DO NOTHING`;
    for (const [key, name] of [["lv_esp32", "ESP32 module"], ["lv_relay", "Relay module"]] as const) {
      await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition) VALUES(${key + "_m"},1,${name},'{}'::jsonb) ON CONFLICT DO NOTHING`;
      await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description,active) VALUES(${key},${key + "_m"},1,'lv_cat',${name},${name},'Module',true) ON CONFLICT(key) DO NOTHING`;
    }
    for (const [i, name, kind, num] of [[0, "GPIO4", "digital", 4], [1, "GND", "ground", null]] as const)
      await db.$executeRaw`INSERT INTO labassist_student.catalog_pins(model_id,model_version,pin_index,name,kind,direction,connector,physical_number,functions) VALUES('lv_esp32_m',1,${i},${name},${kind},'io','header',${num}::int,${name}) ON CONFLICT DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_documents(part_key,url,title,publisher,format,reference_scope,note) VALUES('lv_esp32','https://docs.example.org/esp32.pdf','ESP32 datasheet','Espressif','PDF','module','') ON CONFLICT DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_documents(part_key,url,title,publisher,format,reference_scope,note) VALUES('lv_relay','https://docs.example.org/relay.pdf','Relay datasheet','Maker','PDF','module','') ON CONFLICT DO NOTHING`;
    let pid = "";
    await db.$transaction(async (tx) => {
      const term = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.academic_terms(name,starts_on) VALUES('LV test',current_date) RETURNING id`)[0].id;
      await tx.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term}::uuid)`;
      for (const s of ["a", "b", "c", "d"]) await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${ids[s]}::uuid,${term}::uuid)`;
      for (const group of [["a", "b"], ["c", "d"]]) {
        const p = (await tx.$queryRaw<any[]>`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term}::uuid,'Greenhouse',${head}::uuid) RETURNING id`)[0].id;
        await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${p}::uuid,${sup}::uuid)`;
        for (const s of group) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id) VALUES(${p}::uuid,${term}::uuid,${ids[s]}::uuid)`;
        if (group[0] === "a") pid = p;
      }
      await tx.$executeRaw`INSERT INTO labassist_student.semester_settings(term_id,semester_type,starts_on,ends_on,updated_by) VALUES(${term}::uuid,'REGULAR',(now() AT TIME ZONE 'Asia/Hebron')::date-3,(now() AT TIME ZONE 'Asia/Hebron')::date+40,${head}::uuid)`;
    });
    const snapshot = JSON.stringify({ summary: "ESP32 greenhouse with a pump relay", parts: [{ key: "lv_esp32", quantity: 1 }, { key: "lv_relay", quantity: 1 }], missing: [] });
    const analysis = (await db.$queryRaw<any[]>`INSERT INTO labassist_student.project_ai_analyses(project_id,created_by,title,original_description,original_snapshot,snapshot) VALUES(${pid}::uuid,${ids.a}::uuid,'Greenhouse','ESP32 drives a pump relay',${snapshot}::jsonb,${snapshot}::jsonb) RETURNING id`)[0].id;
    ws = (await (request(app.getHttpServer()) as any).post("/v1/learning-hub/workspaces").set("Authorization", "Bearer " + tokens.a).send({ projectId: pid, title: "Greenhouse", focus: "HARDWARE_EMBEDDED", analysisId: analysis, coreIdea: "x" }).expect(201)).body.id;
    await (request(app.getHttpServer()) as any).patch("/v1" + base()).set("Authorization", "Bearer " + tokens.a).send({ implementationNotes: "PRIVATE_IMPLEMENTATION_NOTE" }).expect(200);
    await (request(app.getHttpServer()) as any).post(`/v1${base()}/invitations`).set("Authorization", "Bearer " + tokens.a).send({ accountId: ids.b }).expect(201);
    const invitation = (await http("get", "/learning-hub", "b").expect(200)).body.invitations[0].id;
    await http("post", `/learning-hub/invitations/${invitation}/accept`, "b").expect(201);
    const draft = (await http("post", `${base()}/plan/draft/generate`).expect(201)).body.draft;
    await (request(app.getHttpServer()) as any).post(`/v1${base()}/plan/draft/approve`).set("Authorization", "Bearer " + tokens.a).send({ expectedRevision: draft.revision }).expect(201);
  });
  afterAll(async () => {
    for (const key of Object.keys(AI_ENV)) delete process.env[key];
    await app?.close();
  });

  it("retrieves only the selected topic's part and verified pins, never the whole project", async () => {
    const { task, topics } = await topicsOf("T1");
    const wiring = topics.find((t) => t.title === "Wiring the ESP32 module");
    expect(wiring).toMatchObject({ kind: "wiring", partKey: "lv_esp32", lesson: "NONE" });
    expect((await http("post", `${base()}/plan/tasks/${task.id}/topics/${wiring.key}/lesson`).expect(201)).body.status).toBe("READY");
    const input = lessonCalls().at(-1)!.input;
    expect(input).toContain("TOPIC: Wiring the ESP32 module");
    expect(input).toContain("TOPIC KIND: wiring");
    expect(input).toContain("LANGUAGE: Arabic explanations with English technical terms");
    expect(lessonCalls().at(-1)!.system).toContain("English term in parentheses");
    expect(input).toContain("[catalog:lv_esp32]");
    expect(input).toContain("[guide:lv_esp32:pins]");
    expect(input).toContain("GPIO4 (#4)");
    expect(input).not.toContain("[catalog:lv_relay]");
    expect(input).not.toContain("relay.pdf");
    expect(input).not.toContain("PRIVATE_IMPLEMENTATION_NOTE");
    expect(input).not.toContain("Catalog parts:");

    // A concept topic gets no component data at all.
    const concept = topics.find((t) => t.title === "Safe circuit assembly and wiring practice");
    expect(concept.partKey).toBeNull();
    await http("post", `${base()}/plan/tasks/${task.id}/topics/${concept.key}/lesson`).expect(201);
    const conceptInput = lessonCalls().at(-1)!.input;
    expect(conceptInput).not.toContain("[catalog:lv_esp32]");
    expect(conceptInput).not.toContain("[catalog:lv_relay]");
  });

  it("persists the complete lesson with validated diagrams, readable sources and no invented links", async () => {
    const { topics } = await topicsOf("T1", "b");
    const wiring = topics.find((t) => t.title === "Wiring the ESP32 module");
    expect(wiring.lesson).toBe("READY");
    const before = calls.length;
    const { lesson: stored } = (await http("get", `${base()}/lessons/${wiring.key}`, "b").expect(200)).body;
    expect(calls.length).toBe(before);
    const c = stored.content;
    expect(c.overview).not.toContain("invented.example");
    expect(c.diagrams.map((d: any) => [d.title, d.evidence])).toEqual([["Verified data line", "verified"], ["Guessed relay line", "illustrative"]]);
    expect(c.diagrams[1].nodes[0].pins[0].label).toBe("GPIO_x");
    expect(c.diagrams[1].edges[0].label).toBe("GPIO_x");
    expect(c.wiring).toMatchObject({ evidence: "verified", rows: [{ to: "ESP32 GPIO4" }] });
    expect(c).toMatchObject({ topicKind: "wiring", parts: [{ key: "lv_esp32", name: "ESP32 module" }], steps: ["Connect GND first"], checklist: ["GND connected"], resources: ["datasheet:lv_esp32:1"] });
    expect(c.testCode).toMatchObject({ expectedOutput: "0 or 1" });
    expect(c.sections[0].sourceRefs).toEqual(["catalog:lv_esp32"]);
    const byId = Object.fromEntries(stored.sources.map((s: any) => [s.id, s]));
    expect(Object.keys(byId).sort()).toEqual(["catalog:lv_esp32", "datasheet:lv_esp32:1", "guide:lv_esp32:pins"]);
    expect(byId["datasheet:lv_esp32:1"]).toMatchObject({ title: "ESP32 datasheet (Espressif)", url: "https://docs.example.org/esp32.pdf" });
    expect(byId["guide:lv_esp32:pins"].title).toBe("ESP32 module pin definitions");
  });

  it("generates once under concurrency and reopens without further AI calls for every member", async () => {
    const { task, topics } = await topicsOf("T1");
    const topic = topics.find((t) => t.title === "GPIO basics");
    const before = lessonCalls().length;
    delay = 300;
    const [ra, rb] = await Promise.all([
      http("post", `${base()}/plan/tasks/${task.id}/topics/${topic.key}/lesson`, "a"),
      http("post", `${base()}/plan/tasks/${task.id}/topics/${topic.key}/lesson`, "b"),
    ]);
    delay = 0;
    expect([ra.body.status, rb.body.status].sort()).toEqual(["GENERATING", "READY"]);
    expect(lessonCalls().length).toBe(before + 1);
    // A plan learning-focus topic is grounded in the part its own task is about, not the rest of the BOM.
    expect(lessonCalls().at(-1)!.input).toContain("[catalog:lv_esp32]");
    expect(lessonCalls().at(-1)!.input).not.toContain("[catalog:lv_relay]");
    for (const who of ["a", "b"]) {
      expect((await http("post", `${base()}/plan/tasks/${task.id}/topics/${topic.key}/lesson`, who).expect(201)).body.status).toBe("READY");
      expect((await http("get", `${base()}/lessons/${topic.key}`, who).expect(200)).body.lesson.content.diagrams.length).toBeGreaterThan(0);
    }
    expect(lessonCalls().length).toBe(before + 1);
    expect(task.status).toBe("TODO");
  });

  it("keeps previously saved lessons unchanged and never regenerates automatically", async () => {
    const { task, topics } = await topicsOf("T1");
    const legacy = topics.find((t) => t.title === "ESP32 module: how it works");
    const old = { overview: "Saved before visuals", sections: [{ kind: "CONCEPT", heading: "Old", body: "Old body", code: "", sourceRefs: [] }], keyPoints: [] };
    await db.$executeRaw`INSERT INTO labassist_student.learning_topic_lessons(workspace_id,topic_key,title,status,content,sources,generated_at,requested_by)
      SELECT ${ws}::uuid,${legacy.key},${legacy.title},'READY',${JSON.stringify(old)}::jsonb,'[]'::jsonb,now(),a.id FROM labassist_student.accounts a WHERE a.university_number='20269001'`;
    const before = calls.length;
    expect((await http("get", `${base()}/lessons/${legacy.key}`).expect(200)).body.lesson.content).toEqual(old);
    expect((await http("post", `${base()}/plan/tasks/${task.id}/topics/${legacy.key}/lesson`).expect(201)).body.lesson.content).toEqual(old);
    expect(calls.length).toBe(before);

    // A failed lesson stays failed on reads; only an explicit request retries it.
    const { task: t2, topics: t2Topics } = await topicsOf("T2");
    const failing = t2Topics[0];
    behavior = () => new LearningAiError("server-error", true);
    await http("post", `${base()}/plan/tasks/${t2.id}/topics/${failing.key}/lesson`).expect(503);
    behavior = (req) => (req.schemaName === "topic_lesson" ? lesson() : plan(req));
    const afterFailure = calls.length;
    for (let i = 0; i < 2; i++) expect((await http("get", `${base()}/lessons/${failing.key}`).expect(200)).body.status).toBe("FAILED");
    expect(calls.length).toBe(afterFailure);
  });

  it("shows standalone topic titles and keeps lessons saved under old fragment titles linked", async () => {
    const { task, topics } = await topicsOf("T3");
    expect(topics.map((t) => t.title)).toEqual(expect.arrayContaining(["Multimeter checks", "Probe placement and probe variation"]));
    expect(topics.some((t) => /^and /i.test(t.title))).toBe(false);
    const oldKey = topicKey("concept", "and probe variation");
    const old = { overview: "Saved under a fragment title", sections: [{ kind: "CONCEPT", heading: "Old", body: "Old body", code: "", sourceRefs: [] }], keyPoints: [] };
    await db.$executeRaw`INSERT INTO labassist_student.learning_topic_lessons(workspace_id,topic_key,title,status,content,sources,generated_at,requested_by)
      SELECT ${ws}::uuid,${oldKey},'and probe variation','READY',${JSON.stringify(old)}::jsonb,'[]'::jsonb,now(),a.id FROM labassist_student.accounts a WHERE a.university_number='20269001'`;
    const linked = (await topicsOf("T3")).topics.find((t) => t.title === "Probe placement and probe variation");
    expect(linked).toMatchObject({ key: oldKey, lesson: "READY" });
    const before = calls.length;
    const opened = (await http("post", `${base()}/plan/tasks/${task.id}/topics/${oldKey}/lesson`).expect(201)).body;
    expect(opened.lesson).toMatchObject({ title: "Probe variation", content: old });
    expect((await http("get", `${base()}/lessons`).expect(200)).body.map((l: any) => l.title)).toContain("Probe variation");
    expect(calls.length).toBe(before);
  });

  it("enforces membership and the student-only scope", async () => {
    const { task, topics } = await topicsOf("T1");
    const key = topics.find((t) => t.lesson === "READY").key;
    await http("get", `${base()}/lessons/${key}`, "").expect(401);
    await http("get", `${base()}/lessons/${key}`, "sup").expect(403);
    await http("get", `${base()}/lessons/${key}`, "c").expect(404);
    await http("get", `${base()}/lessons`, "c").expect(404);
    await http("post", `${base()}/plan/tasks/${task.id}/topics/${key}/lesson`, "c").expect(404);
  });
});
