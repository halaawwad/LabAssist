import { randomInt } from "crypto";
import { Database } from "../../src/database/database.service";
import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { findCatalogIdentityMatches } from "../../src/generated-catalog/catalog-identity";
import { Role } from "../../src/common/security/identity";
import * as ai from "../../src/suggest/aiEngine";
import * as sources from "../../src/generated-catalog/technical-sources";
import { extraction, geminiResponse } from "../helpers/component-extraction";

/** Exercises the identity reuse SQL (regular expressions and the model-number array) on PostgreSQL. */
describe("catalog identity reuse on PostgreSQL", () => {
  const db = new Database();
  const old = process.env.GEMINI_API_KEY;
  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test")) throw new Error("Dedicated disposable database required");
    await db.$connect();
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'sensors','Sensors','Sensors',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
    process.env.GEMINI_API_KEY = "test-only";
  });
  afterAll(async () => {
    process.env.GEMINI_API_KEY = old;
    jest.restoreAllMocks();
    await db.$disconnect();
  });

  it("reuses a generated component by exact model number without mixing variants", async () => {
    const model = `QX${randomInt(100000, 999999)}T`;
    jest.spyOn(sources, "findEvidence").mockResolvedValue({
      documents: [{ url: `https://maker.example/${model}.pdf`, title: `${model} datasheet`, format: "PDF", data: "JVBERi0xLjQ=" }],
    });
    const generateContent = jest.fn(async () => geminiResponse(extraction("Maker", model, { exactIdentity: { manufacturer: "Maker", model, variant: "Unknown", imageMatches: false } })));
    jest.spyOn(ai, "createAiClient").mockReturnValue({ models: { generateContent } } as any);
    const service = new GeneratedCatalogService(db);
    const actor = { id: "00000000-0000-4000-8000-000000000001", role: Role.STUDENT } as any;
    const created = await service.resolve(actor, `Maker ${model}`);
    expect(created.generated).toBe(true);

    expect(await findCatalogIdentityMatches(db, model)).toEqual([expect.objectContaining({ key: created.key })]);
    expect(await findCatalogIdentityMatches(db, `maker ${model.toLowerCase()}`)).toEqual([expect.objectContaining({ key: created.key })]);
    expect(await findCatalogIdentityMatches(db, `${model} waterproof probe`)).toEqual([]);
    expect(await findCatalogIdentityMatches(db, model.slice(0, -1))).toEqual([]);
    // Requesting only the model number reuses the stored component: no search or AI call.
    expect(await service.resolve(actor, model)).toEqual({ key: created.key, generated: false });
    expect(generateContent).toHaveBeenCalledTimes(1);
    const rows = await db.$queryRaw<any[]>`SELECT m.definition->'engineering'->>'contract' AS contract, m.definition->'generation'->>'status' AS status FROM labassist_student.catalog_models m WHERE m.id=${created.key}`;
    expect(rows[0]).toEqual({ contract: "labassist.component-geometry/1", status: "PARTIAL" });
  });
});
