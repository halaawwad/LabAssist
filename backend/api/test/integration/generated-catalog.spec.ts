import { Database } from "../../src/database/database.service";
import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import * as ai from "../../src/suggest/aiEngine";
import * as sources from "../../src/generated-catalog/technical-sources";
import { createHash, randomUUID } from "crypto";
import { engineering, terminal } from "../helpers/component-extraction";
import { syntheticEvidence, syntheticGeometry, syntheticProvider } from "../helpers/synthetic-component";

// The synthetic description arrives without its build plan: it is rejected and best effort decides publication.
const { buildPlan: _plan, ...synthetic } = syntheticGeometry();
// This datasheet documents pin names without package pin numbers.
const geometry = { ...synthetic, pins: synthetic.pins.map(({ number: _number, ...pin }: any) => pin) };

const actor = { id: "00000000-0000-4000-8000-000000000001", role: Role.STUDENT } as any;
// Specific identities (they contain digits) are only accepted with a retrieved datasheet and image.
const evidence = {
  documents: [{ url: "https://maker.example/sensor.pdf", title: "Sensor datasheet", format: "PDF" as const, data: "JVBERi0xLjQ=" }],
  image: { url: "https://maker.example/sensor.png", mimeType: "image/png", data: "iVBORw0KGgo=", sha256: createHash("sha256").update(Buffer.from("iVBORw0KGgo=", "base64")).digest("hex") },
};
const generated = (name: string, manufacturer: string, model: string) => ({
  exactIdentity: { manufacturer, model, variant: "Unknown", imageMatches: true },
  technicalDetails: [{ label: "Supply voltage", value: "3.3 V", sourceIndex: 0 }],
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
  // Pinout documented by the datasheet (source 0) without package pin numbers.
  engineering: engineering({
    terminals: [
      terminal("VCC", { kind: "power", function: "Power supply input", electricalEvidence: { status: "DOCUMENTED", sourceIndex: 0 } }),
      terminal("GND", { kind: "ground", function: "Ground connection", electricalEvidence: { status: "DOCUMENTED", sourceIndex: 0 } }),
    ],
  }),
});
describe("generated catalog persistence", () => {
  const db = new Database();
  const service = new GeneratedCatalogService(db);
  const oldKey = process.env.GEMINI_API_KEY;
  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test"))
      throw new Error("Dedicated disposable database required");
    await db.$connect();
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'sensors','Sensors','Sensors',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
    // Other integration suites truncate catalog categories; the generated fixture can fall back to parts.
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'parts','Parts','Parts',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
    process.env.GEMINI_API_KEY = "test-only";
  });
  afterAll(async () => {
    process.env.GEMINI_API_KEY = oldKey;
    await db.$disconnect();
  });
  let discover: jest.SpyInstance;
  beforeEach(() => {
    discover = jest.spyOn(sources, "findEvidence").mockResolvedValue(evidence);
  });
  afterEach(() => jest.restoreAllMocks());
  it("reuses exact matches and serializes generation for all students", async () => {
    const id = randomUUID();
    const name = `Test Sensor ${id}`;
    // Consistent documented evidence: the datasheet, a page documenting SIG (no package pin number) and two
    // images of the same board, read by two pin-mapping passes; the review cannot complete, so it degrades.
    const { evidence: documented, images } = syntheticEvidence(name, evidence.documents);
    discover.mockResolvedValue(documented);
    const { number: _number, ...sig } = syntheticGeometry(evidence.documents.length).pins[0];
    const provider = syntheticProvider(name, images, { ...generated(name, "Test", `Sensor ${id}`), ...syntheticGeometry(evidence.documents.length), pins: [sig] }, evidence.documents);
    const generateContent = provider.generateContent;
    jest.spyOn(ai, "createAiClient").mockReturnValue({ models: { generateContent } } as any);
    const [a, b] = await Promise.all([service.resolve(actor, name), service.resolve(actor, name)]);
    expect(a.key).toBe(b.key);
    expect(discover).toHaveBeenCalledTimes(1);
    // Serialized: one extraction for both students.
    expect(provider.stages.extraction).toBe(1);
    const calls = generateContent.mock.calls.length;
    expect([a.generated, b.generated].sort()).toEqual([false, true]);
    const rows = await db.$queryRaw<
      any[]
    >`SELECT p.name_en,m.sealed,m.definition FROM labassist_student.catalog_parts p JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version WHERE p.key=${a.key}`;
    expect(rows[0]).toMatchObject({
      name_en: name,
      sealed: true,
      definition: { verification: "PARTIALLY_VERIFIED", approximateModel: true },
    });
    expect(rows[0].definition.pins[0]).toMatchObject({ name: "SIG" });
    expect(rows[0].definition.pins[0].physicalNumber).toBeUndefined();
    await service.resolve({ ...actor, id: "00000000-0000-4000-8000-000000000002" }, name);
    expect(generateContent).toHaveBeenCalledTimes(calls);
  });
  it("rejects invalid pin specifications without persisting a component", async () => {
    const name = "Invalid Sensor ZP-48";
    const raw = { ...generated(name, "Invalid", "Sensor ZP-48"), ...geometry };
    // A powered pin without any ground pin is not a valid specification.
    raw.partSpec.pins = [{ name: "VCC", kind: "power", logicVoltage: null }];
    raw.pins = [{ ...geometry.pins[0], name: "VCC", kind: "power", function: "Power supply input" }];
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
