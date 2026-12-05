import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import * as sources from "../../src/generated-catalog/technical-sources";

/** Resolves a generic name through the source-free fallback and returns the stored definition. */
async function fallbackDefinition(name: string) {
  const inserts: { sql: string; args: unknown[] }[] = [];
  const tx = {
    $executeRaw: jest.fn(async (strings: TemplateStringsArray, ...args: unknown[]) => {
      inserts.push({ sql: strings.join("?"), args });
      return 1;
    }),
    $queryRaw: jest.fn(async () => []),
  };
  const service = new GeneratedCatalogService({ $transaction: async (run: any) => run(tx) } as any);
  await service.resolve({ id: "student", role: Role.STUDENT } as any, name);
  const model = inserts.find((row) => row.sql.includes("INSERT INTO labassist_student.catalog_models"))!;
  return JSON.parse(model.args[2] as string);
}

describe("unverified fallback dimensions", () => {
  const original = process.env.GEMINI_API_KEY;
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-only";
    jest.spyOn(sources, "findEvidence").mockRejectedValue(new Error("grounding unavailable"));
  });
  afterEach(() => {
    process.env.GEMINI_API_KEY = original;
    jest.restoreAllMocks();
  });

  it.each([
    ["silicone tubing", "tube", { width: 100, depth: 10, height: 10 }],
    ["jumper wires", "cable", { width: 100, depth: 5, height: 5 }],
  ])("puts the length of %s in width (X), not height", async (name, modelType, dimensionsMm) => {
    const definition = await fallbackDefinition(name);
    expect(definition.spec.physical).toMatchObject({ modelType, dimensionsMm });
    // customPartDefinition converts mm to scene units: the length lies along X.
    expect(definition.w).toBe(dimensionsMm.width / 10);
    expect(definition.h).toBe(dimensionsMm.height / 10);
    expect(definition.w).toBeGreaterThan(definition.h);
  });
});
