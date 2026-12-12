import { OpenAiLearningProvider, learningAiBlocker, learningAiConfig } from "../../src/learning-hub/learning-ai";
import { currentWeek, dependencyWarnings, guardFacts, planWeeks, validatePlan, validateReschedule } from "../../src/learning-hub/plan-rules";

const task = (key: string, week: number, category: string, dependsOn: string[] = [], extra: object = {}) => ({
  key, week, title: `Task ${key}`, description: "", category, dependsOn, estimatedHours: 4, learningFocus: "", sourceRefs: [], ...extra,
});
const plan = (tasks: object[], weeks = [{ week: 1, goal: "Start", milestone: "Parts ordered" }]) => ({ summary: "Plan", reply: "Done", weeks, tasks });
const base = [task("T1", 1, "DESIGN"), task("T2", 2, "TESTING", ["T1"]), task("T3", 3, "DEBUGGING", ["T2"]), task("T4", 3, "DOCUMENTATION"), task("T5", 4, "DEFENSE", ["T4"])];
const ctx = { weekCount: 4, sourceIds: new Set(["catalog:esp32", "datasheet:esp32:1"]), sourceText: "ESP32 module. Typical supply voltage: 3.3 V" };

describe("Sprint 8 plan rules", () => {
  it("accepts a complete plan and repairs unknown sources, dependencies and late defense", () => {
    const result = validatePlan(plan([...base.slice(0, 4), task("T5", 1, "DEFENSE", ["T9", "T5"], { sourceRefs: ["catalog:esp32", "made-up:1"] })]), ctx)!;
    expect(result.tasks.find((t) => t.key === "T5")).toMatchObject({ week: 4, dependsOn: [], sourceRefs: ["catalog:esp32"] });
    expect(result.repaired).toEqual(expect.arrayContaining(["unknown-source", "unknown-dependency", "defense-moved-to-final-week"]));
  });

  it("rejects cycles, missing testing/debugging/documentation/defense, missing milestones and out-of-window weeks", () => {
    expect(validatePlan(plan([...base.slice(1), task("T1", 1, "DESIGN", ["T3"])]), ctx)).toBeNull();
    expect(validatePlan(plan(base.filter((t) => t.category !== "DEBUGGING")), ctx)).toBeNull();
    expect(validatePlan(plan(base, [{ week: 1, goal: "Start", milestone: "" }]), ctx)).toBeNull();
    expect(validatePlan(plan([...base, task("T6", 9, "HARDWARE")]), ctx)).toBeNull();
    expect(validatePlan(plan([...base, task("T6", 2, "WEB_APP")]), ctx)).toBeNull();
    expect(validatePlan(plan([...base, task("T1", 2, "HARDWARE")]), ctx)).toBeNull();
  });

  it("never keeps technical values that are not in the retrieved sources", () => {
    expect(guardFacts("Power the ESP32 from 3.3 V and a 5V relay drawing 70 mA", ctx.sourceText)).toEqual({
      cleaned: "Power the ESP32 from 3.3 V and a [value: check the datasheet] relay drawing [value: check the datasheet]",
      removed: true,
    });
    const result = validatePlan(plan(base.map((t) => (t.key === "T1" ? { ...t, description: "Use a 220Ω resistor" } : t))), ctx)!;
    expect(result.tasks[0].description).toBe("Use a [value: check the datasheet] resistor");
    expect(result.repaired).toContain("unverified-value");
  });

  it("keeps rescheduling to unfinished tasks in current or later weeks", () => {
    const tasks = [{ key: "T1", week: 1, status: "DONE" as const }, { key: "T2", week: 1, status: "TODO" as const }, { key: "T3", week: 2, status: "IN_PROGRESS" as const }];
    expect(validateReschedule({ reason: "Behind", moves: [{ taskKey: "T1", toWeek: 3 }, { taskKey: "T2", toWeek: 1 }, { taskKey: "T2", toWeek: 3 }, { taskKey: "T3", toWeek: 9 }, { taskKey: "T9", toWeek: 3 }] }, { tasks, currentWeek: 2, weekCount: 4 }))
      .toEqual({ reason: "Behind", moves: [{ taskKey: "T2", toWeek: 3 }] });
    expect(validateReschedule({ reason: "x" }, { tasks, currentWeek: 2, weekCount: 4 })).toBeNull();
  });

  it("reports dependency warnings without blocking and builds weeks up to the semester end", () => {
    expect(dependencyWarnings([
      { key: "T1", week: 3, status: "TODO", dependsOn: [] },
      { key: "T2", week: 2, status: "DONE", dependsOn: ["T1", "T7"] },
    ])).toEqual([{ taskKey: "T2", dependsOn: "T1", reason: "SCHEDULED_LATER" }, { taskKey: "T2", dependsOn: "T7", reason: "MISSING" }]);
    const weeks = planWeeks("2027-02-01", "2027-02-17");
    expect(weeks).toEqual([
      { week: 1, startsOn: "2027-02-01", endsOn: "2027-02-07" },
      { week: 2, startsOn: "2027-02-08", endsOn: "2027-02-14" },
      { week: 3, startsOn: "2027-02-15", endsOn: "2027-02-17" },
    ]);
    expect([currentWeek(weeks, "2027-01-01"), currentWeek(weeks, "2027-02-09"), currentWeek(weeks, "2027-09-01")]).toEqual([1, 2, 3]);
  });

  it("keeps AI off unless a provider, paid approval, budget and pricing are all configured", () => {
    const fake = { name: "x", model: "m", generate: jest.fn() };
    expect(learningAiBlocker(learningAiConfig({}), fake)).toBe("disabled");
    const env = { LEARNING_AI_PROVIDER: "openai", LEARNING_AI_PAID_REQUESTS_ENABLED: "true", LEARNING_AI_MONTHLY_BUDGET_USD: "5" };
    expect(learningAiBlocker(learningAiConfig(env), fake)).toBe("pricing-not-configured");
    expect(learningAiBlocker(learningAiConfig({ ...env, LEARNING_AI_INPUT_USD_PER_MTOK: "1", LEARNING_AI_OUTPUT_USD_PER_MTOK: "4" }), fake)).toBeNull();
    expect(learningAiConfig(env).model).toBe("gpt-6.2-sol");
  });
});

describe("Sprint 8 OpenAI Responses provider (mocked, no network)", () => {
  const request = { system: "s", input: "i", schemaName: "weekly_plan", schema: {}, maxOutputTokens: 100, timeoutMs: 1000, validate: (raw: unknown) => ((raw as any)?.ok ? raw : null) };
  const reply = (status: number, body: unknown) => jest.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  it("sends a strict structured request and returns parsed output with usage", async () => {
    const fetcher = reply(200, { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: '{"ok":true}' }] }], usage: { input_tokens: 10, output_tokens: 5 } });
    const result = await new OpenAiLearningProvider("sk-test", "gpt-6.2-sol", fetcher as any).generate(request);
    expect(result).toEqual({ value: { ok: true }, usage: { inputTokens: 10, outputTokens: 5 } });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(JSON.parse(init.body)).toMatchObject({ model: "gpt-6.2-sol", store: false, text: { format: { type: "json_schema", strict: true } } });
  });
  it("classifies failures and whether they may have been billed", async () => {
    const run = (fetcher: jest.Mock) => new OpenAiLearningProvider("sk-test", "m", fetcher as any).generate(request).catch((e) => ({ code: e.code, charged: e.charged }));
    expect(await run(reply(429, {}))).toEqual({ code: "rate-limit", charged: false });
    expect(await run(reply(500, {}))).toEqual({ code: "server-error", charged: true });
    expect(await run(reply(200, { status: "incomplete", output: [] }))).toEqual({ code: "bad-response", charged: true });
    expect(await run(reply(200, { status: "completed", output: [{ type: "message", content: [{ type: "refusal" }] }] }))).toEqual({ code: "blocked", charged: true });
    expect(await run(reply(200, { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: '{"ok":false}' }] }] }))).toEqual({ code: "bad-response", charged: true });
    expect(await run(jest.fn().mockRejectedValue(Object.assign(new Error("t"), { name: "TimeoutError" })))).toEqual({ code: "timeout", charged: true });
  });
});
