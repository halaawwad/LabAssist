import { Database } from "../../src/database/database.service";
import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import * as ai from "../../src/suggest/aiEngine";
import { randomUUID } from "crypto";

const actor = { id: "00000000-0000-4000-8000-000000000001", role: Role.STUDENT } as any;
const generated = (name: string) => ({
  name,
  whatItIs: "A small electronic sensor module for measuring an environmental condition.",
  typicalPins: [
    { name: "VCC", function: "Power supply input" },
    { name: "GND", function: "Ground connection" },
  ],
  voltage: "3.3 V",
  typicalUse: "Used in a student project to measure environmental conditions.",
  projectFit: "This sensor module can provide measurements for an electronic project.",
  safetyNotes: ["Verify the supply voltage before connecting this module."],
  partSpec: {
    category: "Sensors",
    boardSizeMm: { width: 20, depth: 20 },
    operatingVoltage: { min: 3.3, max: 3.3 },
    pins: [
      { name: "VCC", kind: "power", logicVoltage: null },
      { name: "GND", kind: "ground", logicVoltage: null },
    ],
  },
});
describe("generated catalog persistence", () => {
  const db = new Database();
  const service = new GeneratedCatalogService(db);
  const oldKey = process.env.GEMINI_API_KEY;
  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("sprint6_generated_catalog_test"))
      throw new Error("Dedicated disposable database required");
    await db.$connect();
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) VALUES('sensors','Sensors','Sensors',1) ON CONFLICT DO NOTHING`;
    process.env.GEMINI_API_KEY = "test-only";
  });
  afterAll(async () => {
    process.env.GEMINI_API_KEY = oldKey;
    await db.$disconnect();
  });
  it("reuses exact matches and serializes generation for all students", async () => {
    const name = `Test Sensor ${randomUUID()}`;
    const generateContent = jest.fn(async () => ({ text: JSON.stringify(generated(name)) }));
    jest.spyOn(ai, "createAiClient").mockReturnValue({ models: { generateContent } } as any);
    const [a, b] = await Promise.all([service.resolve(actor, name), service.resolve(actor, name)]);
    expect(a.key).toBe(b.key);
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect([a.generated, b.generated].sort()).toEqual([false, true]);
    const rows = await db.$queryRaw<
      any[]
    >`SELECT p.name_en,m.sealed,m.definition FROM labassist_student.catalog_parts p JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version WHERE p.key=${a.key}`;
    expect(rows[0]).toMatchObject({
      name_en: name,
      sealed: true,
      definition: { verification: "AI_GENERATED_UNVERIFIED", approximateModel: true },
    });
    expect(rows[0].definition.pins[0].physicalNumber).toBeUndefined();
    await service.resolve({ ...actor, id: "00000000-0000-4000-8000-000000000002" }, name);
    expect(generateContent).toHaveBeenCalledTimes(1);
  });
  it("rejects invalid pin specifications without persisting a component", async () => {
    const name = "Invalid Sensor ZP-48";
    const raw = generated(name);
    raw.partSpec.pins = [];
    jest
      .spyOn(ai, "createAiClient")
      .mockReturnValue({
        models: { generateContent: jest.fn(async () => ({ text: JSON.stringify(raw) })) },
      } as any);
    await expect(service.resolve(actor, name)).rejects.toThrow("could not be validated");
    const rows = await db.$queryRaw<
      any[]
    >`SELECT key FROM labassist_student.catalog_parts WHERE name_en=${name}`;
    expect(rows).toHaveLength(0);
  });
});
