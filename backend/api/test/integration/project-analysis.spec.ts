import "reflect-metadata";
import request from "supertest";
import { Test } from "@nestjs/testing";
import { configureApp } from "../../src/configure-app";
import { SessionGuard } from "../../src/auth/guards/session.guard";
import { DatabaseModule } from "../../src/database/database.module";
import { Database } from "../../src/database/database.service";
import { SuggestModule } from "../../src/suggest/suggest.module";
import * as engine from "../../src/suggest/aiEngine";

describe("project analysis API", () => {
  let app: any;
  const generateContent = jest.fn();
  const findMany = jest.fn().mockResolvedValue([{ key: "board", name_en: "Board", name_ar: "لوحة", category_id: "controllers", description: "controller", typical_supply_voltage: null }]);
  beforeAll(async () => {
    process.env.GEMINI_API_KEY = "test-secret";
    process.env.MAIL_ENCRYPTION_KEY = "a".repeat(64);
    jest.spyOn(engine, "createAiClient").mockReturnValue({ models: { generateContent } } as any);
    const module = await Test.createTestingModule({ imports: [DatabaseModule, SuggestModule] })
      .overrideProvider(Database).useValue({ catalog_parts: { findMany } })
      .overrideGuard(SessionGuard).useValue({ canActivate: (context: any) => { const req = context.switchToHttp().getRequest(); if (!req.headers.authorization) return false; req.actor = { role: req.headers.authorization === "Bearer student" ? "STUDENT" : "SUPERVISOR" }; return true; } }).compile();
    app = configureApp(module.createNestApplication(), { logRequest: () => {} }); await app.init();
  });
  afterAll(async () => { if (app) await app.close(); delete process.env.GEMINI_API_KEY; jest.restoreAllMocks(); });
  it("checks authentication, student role and request validation", async () => {
    expect((await request(app.getHttpServer()).post("/v1/project-analysis").send({ description: "idea" })).status).toBe(403);
    expect((await request(app.getHttpServer()).post("/v1/project-analysis").set("Authorization", "Bearer staff").send({ description: "idea" })).status).toBe(403);
    expect((await request(app.getHttpServer()).post("/v1/project-analysis").set("Authorization", "Bearer student").send({ description: " " })).status).toBe(400);
  });
  it("uses database context, validates catalog keys and keeps missing parts separate", async () => {
    generateContent.mockResolvedValueOnce({ text: JSON.stringify({ language: "ar", summary: "ملخص", parts: [{ key: "board", quantity: 1, role: "تحكم", reason: "للتحكم" }, { key: "invented", quantity: 1, role: "x", reason: "y" }], missing: [{ name: "محرك", quantity: 2, role: "حركة", reason: "للحركة", price: 10 }] }) });
    const res = await request(app.getHttpServer()).post("/v1/project-analysis").set("Authorization", "Bearer student").send({ description: "مشروع محرك" });
    expect(res.status).toBe(201); expect(res.body.parts).toEqual([{ key: "board", name: "لوحة", quantity: 1, role: "تحكم", reason: "للتحكم" }]);
    expect(res.body.missing).toEqual([{ name: "محرك", quantity: 2, role: "حركة", reason: "للحركة" }]); expect(res.body.dropped).toBe(1);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { active: true } }));
    expect(generateContent.mock.calls[0][0].config.systemInstruction).toContain("board | Board");
  });
  it("excludes missing components with unverified specifications in any text field", async () => {
    generateContent.mockResolvedValueOnce({ text: JSON.stringify({ language: "en", summary: "Irrigation", parts: [], missing: [
      { name: "Solar panel (6V-12V)", quantity: 1, role: "Power", reason: "Required" },
      { name: "Battery", quantity: 1, role: "Stores 12V power", reason: "Required" },
      { name: "Battery", quantity: 1, role: "Stores power", reason: "Uses Li-ion chemistry" },
      { name: "Solar panel", quantity: 1, role: "Provides power", reason: "Needed outdoors" },
      { name: "solar panel \u0661\u0662", quantity: 1, role: "power", reason: "needed" }
    ] }) });
    const res = await request(app.getHttpServer()).post("/v1/project-analysis").set("Authorization", "Bearer student").send({ description: "irrigation" });
    expect(res.status).toBe(201);
    expect(res.body.missing).toEqual([{ name: "Solar panel", quantity: 1, role: "Provides power", reason: "Needed outdoors" }]);
    expect(res.body.dropped).toBe(4);
    const call = generateContent.mock.calls.at(-1)![0];
    expect(call.model).toBe("gemini-3.1-flash-lite");
    expect(call.config.systemInstruction).toContain("Never include voltage");
  });
  it("returns a safe error for malformed AI output", async () => {
    generateContent.mockResolvedValueOnce({ text: "not json" });
    const res = await request(app.getHttpServer()).post("/v1/project-analysis").set("Authorization", "Bearer student").send({ description: "idea" });
    expect(res.status).toBe(503); expect(JSON.stringify(res.body)).not.toContain("test-secret");
  });
});
