import "reflect-metadata";
import request from "supertest";
import { Test } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { configureApp } from "../../src/configure-app";
import { SessionGuard } from "../../src/auth/guards/session.guard";
import { DatabaseModule } from "../../src/database/database.module";
import { Database } from "../../src/database/database.service";
import { SuggestModule } from "../../src/suggest/suggest.module";
import { SaveBomSuggestionsDto } from "../../src/project-work/project-work.dto";
import * as engine from "../../src/suggest/aiEngine";
import * as sources from "../../src/generated-catalog/technical-sources";
import * as tavily from "../../src/generated-catalog/tavily";

const exact = (identity: string, extra: Record<string, unknown> = {}) => ({
  name: identity,
  identity,
  identityKind: "model",
  manufacturer: "",
  modelNumber: "",
  specifications: [{ label: "Supply voltage", value: "3.0-5.5 V" }],
  compatibility: [],
  quantity: 1,
  role: "Measures temperature",
  reason: "The project reads water temperature",
  ...extra,
});
const answer = (missing: unknown[], parts: unknown[] = []) => ({ text: JSON.stringify({ language: "en", summary: "Plan", parts, missing }) });

describe("project analysis API", () => {
  let app: any;
  const generateContent = jest.fn();
  const findMany = jest.fn().mockResolvedValue([{ key: "board", name_en: "Board", name_ar: "لوحة", category_id: "controllers", description: "controller", typical_supply_voltage: null }]);
  const queryRaw = jest.fn(async (..._args: unknown[]): Promise<unknown[]> => []);
  const post = (description: string) =>
    request(app.getHttpServer()).post("/v1/project-analysis").set("Authorization", "Bearer student").send({ description });
  beforeAll(async () => {
    process.env.GEMINI_API_KEY = "test-secret";
    process.env.MAIL_ENCRYPTION_KEY = "a".repeat(64);
    jest.spyOn(engine, "createAiClient").mockReturnValue({ models: { generateContent } } as any);
    const module = await Test.createTestingModule({ imports: [DatabaseModule, SuggestModule] })
      .overrideProvider(Database).useValue({ catalog_parts: { findMany }, $queryRaw: queryRaw })
      .overrideGuard(SessionGuard).useValue({ canActivate: (context: any) => { const req = context.switchToHttp().getRequest(); if (!req.headers.authorization) return false; req.actor = { role: req.headers.authorization === "Bearer student" ? "STUDENT" : "SUPERVISOR" }; return true; } }).compile();
    app = configureApp(module.createNestApplication(), { logRequest: () => {} }); await app.init();
  });
  beforeEach(() => {
    generateContent.mockReset();
    queryRaw.mockReset();
    queryRaw.mockResolvedValue([]);
    delete process.env.GEMINI_MODEL;
  });
  afterAll(async () => { if (app) await app.close(); delete process.env.GEMINI_API_KEY; jest.restoreAllMocks(); });

  it("checks authentication, student role and request validation", async () => {
    expect((await request(app.getHttpServer()).post("/v1/project-analysis").send({ description: "idea" })).status).toBe(403);
    expect((await request(app.getHttpServer()).post("/v1/project-analysis").set("Authorization", "Bearer staff").send({ description: "idea" })).status).toBe(403);
    expect((await post(" ")).status).toBe(400);
  });

  it("uses database context, validates catalog keys and keeps exact missing components separate", async () => {
    generateContent.mockResolvedValueOnce({ text: JSON.stringify({ language: "ar", summary: "ملخص", parts: [{ key: "board", quantity: 1, role: "تحكم", reason: "للتحكم" }, { key: "invented", quantity: 1, role: "x", reason: "y" }], missing: [exact("Toshiba TB6612FNG", { name: "TB6612FNG", manufacturer: "Toshiba", modelNumber: "TB6612FNG", quantity: 2, role: "حركة", reason: "للحركة", price: 10 })] }) });
    const res = await post("مشروع محرك");
    expect(res.status).toBe(201);
    expect(res.body.parts).toEqual([{ key: "board", name: "لوحة", quantity: 1, role: "تحكم", reason: "للتحكم" }]);
    // The item shape is unchanged for the web/mobile clients; `price` from the model is not passed through.
    expect(res.body.missing).toEqual([{ name: "TB6612FNG", identity: "Toshiba TB6612FNG", quantity: 2, role: "حركة", reason: "للحركة" }]);
    expect(res.body.dropped).toBe(1);
    expect(res.body.recommendations).toEqual([expect.objectContaining({
      identity: "Toshiba TB6612FNG", manufacturer: "Toshiba", modelNumber: "TB6612FNG", kind: "model",
      specifications: [{ label: "Supply voltage", value: "3.0-5.5 V" }],
      identityStatus: "AI_RECOMMENDED_UNVERIFIED",
      catalog: { status: "NOT_IN_CATALOG", key: null }, generation: "AVAILABLE_ON_REQUEST",
    })]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { active: true } }));
    const call = generateContent.mock.calls[0][0];
    expect(call.config.systemInstruction).toContain("board | Board");
    expect(call.config.systemInstruction).toContain("specific, real, commercially identifiable");
    expect(call.config.responseJsonSchema.properties.missing.items.required).toEqual(expect.arrayContaining(["identity", "identityKind", "specifications"]));
    expect(call.model).toBe("gemini-3.1-flash-lite");
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("uses the configured Gemini model", async () => {
    process.env.GEMINI_MODEL = "configured-model";
    generateContent.mockResolvedValueOnce(answer([exact("DS18B20")]));
    expect((await post("thermometer")).status).toBe(201);
    expect(generateContent.mock.calls[0][0].model).toBe("configured-model");
  });

  it("sends generic recommendations for one correction and accepts the exact replacement", async () => {
    generateContent
      .mockResolvedValueOnce(answer([exact("Temperature Sensor", { name: "Temperature Sensor" }), exact("HC-SR04")]))
      .mockResolvedValueOnce({ text: JSON.stringify({ missing: [{ replaces: "Temperature Sensor", ...exact("DS18B20", { name: "DS18B20 temperature sensor", manufacturer: "Analog Devices" }) }] }) });
    const res = await post("Water tank monitor");
    expect(res.status).toBe(201);
    expect(res.body.missing.map((item: any) => item.identity)).toEqual(["HC-SR04", "DS18B20"]);
    expect(res.body.corrected).toBe(1);
    expect(res.body.unresolved).toEqual([]);
    expect(generateContent).toHaveBeenCalledTimes(2);
    const correction = generateContent.mock.calls[1][0];
    expect(correction.contents).toContain('"rule":"generic"');
    expect(correction.config.responseJsonSchema.properties.missing.items.required).toContain("replaces");
  });

  it("never returns generic or disguised names as exact recommendations", async () => {
    generateContent
      .mockResolvedValueOnce(answer([
        exact("Microcontroller"), exact("12V Water Pump"), exact("Temperature Sensor V2"), exact("ESP32-XXXX"),
        exact("Generic DC Motor 12V"), exact("Resistor", { identityKind: "passive", specifications: [] }),
        exact("Espressif ESP32-WROOM-32E", { name: "WiFi module", manufacturer: "Espressif", modelNumber: "ESP32-WROOM-32E" }),
        exact("220 Ω ±5% 1/4 W carbon film resistor, axial", { name: "220 Ω resistor", identityKind: "passive", manufacturer: "Generic", modelNumber: "CFR-25JB-52-220R", specifications: [] }),
      ]))
      // The correction answer is still generic or invents a placeholder model number.
      .mockResolvedValueOnce({ text: JSON.stringify({ missing: [{ replaces: "Microcontroller", ...exact("Microcontroller Board") }, { replaces: "12V Water Pump", ...exact("Pump Model XXX-1") }] }) });
    const res = await post("Plant watering");
    expect(res.status).toBe(201);
    expect(res.body.missing).toEqual([
      // The display name is repaired so it carries the model number.
      { name: "Espressif ESP32-WROOM-32E", identity: "Espressif ESP32-WROOM-32E", quantity: 1, role: "Measures temperature", reason: "The project reads water temperature" },
      { name: "220 Ω resistor", identity: "220 Ω ±5% 1/4 W carbon film resistor, axial", quantity: 1, role: "Measures temperature", reason: "The project reads water temperature" },
    ]);
    const resistor = res.body.recommendations.find((r: any) => r.kind === "passive");
    // No manufacturer placeholder and no part number that is not in the identity.
    expect(resistor).toMatchObject({ manufacturer: null, modelNumber: null });
    expect(res.body.unresolved.map((item: any) => item.name)).toEqual(["Microcontroller", "12V Water Pump", "Temperature Sensor V2", "ESP32-XXXX", "Generic DC Motor 12V", "Resistor"]);
    expect(res.body.unresolved[0].reason).toMatch(/exact commercial model/);
    expect(res.body.dropped).toBe(6);
  });

  it("keeps valid recommendations when the correction request fails", async () => {
    generateContent.mockResolvedValueOnce(answer([exact("Relay Module"), exact("DS18B20")])).mockRejectedValueOnce(new TypeError("fetch failed"));
    const res = await post("Heater control");
    expect(res.status).toBe(201);
    expect(res.body.missing.map((item: any) => item.identity)).toEqual(["DS18B20"]);
    expect(res.body.unresolved).toEqual([expect.objectContaining({ name: "Relay Module" })]);
  });

  it("reuses an existing catalog component instead of offering generation", async () => {
    queryRaw.mockImplementation(async (...args: unknown[]) => {
      const values = args.slice(1);
      return values.includes("texas instruments ne555p")
        ? [{ key: "generated-abc", name_en: "Texas Instruments NE555P", name_ar: "Texas Instruments NE555P", direct: true, model: "NE555P" }]
        : [];
    });
    generateContent.mockResolvedValueOnce(answer([exact("Texas Instruments NE555P", { quantity: 2 }), exact("HC-SR04")]));
    const res = await post("Timer project");
    expect(res.status).toBe(201);
    expect(res.body.parts).toEqual([{ key: "generated-abc", name: "Texas Instruments NE555P", identity: "Texas Instruments NE555P", quantity: 2, role: "Measures temperature", reason: "The project reads water temperature" }]);
    expect(res.body.missing.map((item: any) => item.identity)).toEqual(["HC-SR04"]);
    expect(res.body.recommendations.map((r: any) => [r.identity, r.catalog.status, r.generation])).toEqual([
      ["Texas Instruments NE555P", "GENERATED", "NOT_NEEDED"],
      ["HC-SR04", "NOT_IN_CATALOG", "AVAILABLE_ON_REQUEST"],
    ]);
  });

  it("does not search, download or generate anything before the student presses Generate", async () => {
    const discover = jest.spyOn(sources, "findEvidence");
    const search = jest.spyOn(tavily, "tavilySearch");
    const download = jest.spyOn(sources, "publicResource");
    generateContent.mockResolvedValueOnce(answer([exact("HC-SR04"), exact("Temperature Sensor")])).mockResolvedValueOnce({ text: JSON.stringify({ missing: [] }) });
    expect((await post("Distance alarm")).status).toBe(201);
    expect(discover).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
    // Only the analysis and the correction request reach Gemini; no component extraction.
    expect(generateContent).toHaveBeenCalledTimes(2);
    for (const [call] of generateContent.mock.calls) {
      expect(call.config.responseJsonSchema.properties.engineering).toBeUndefined();
      expect(JSON.stringify(call.contents)).not.toContain("inlineData");
    }
    discover.mockRestore(); search.mockRestore(); download.mockRestore();
  });

  it("returns items the existing BOM save endpoint accepts unchanged", async () => {
    generateContent.mockResolvedValueOnce(answer([exact("Toshiba TB6612FNG", { manufacturer: "Toshiba", modelNumber: "TB6612FNG", compatibility: ["3.3 V logic"] })], [{ key: "board", quantity: 1, role: "Controls", reason: "Needed" }]));
    const res = await post("Robot");
    // The web client sends parts (key renamed to catalogKey) and missing items as they are.
    const items = [...res.body.parts.map(({ key, ...part }: any) => ({ ...part, catalogKey: key })), ...res.body.missing];
    const dto = plainToInstance(SaveBomSuggestionsDto, { items });
    expect(await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);
  });

  it("returns a safe error for malformed AI output", async () => {
    generateContent.mockResolvedValueOnce({ text: "not json" });
    const res = await post("idea");
    expect(res.status).toBe(503); expect(JSON.stringify(res.body)).not.toContain("test-secret");
  });
});
