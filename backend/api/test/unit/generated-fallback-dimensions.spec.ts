import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import * as sources from "../../src/generated-catalog/technical-sources";
import { customPartDefinition } from '../../src/generated-catalog/aipm-parts';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

/** Missing source evidence must never publish a placeholder. */
async function rejectFallback(name: string) {
  const inserts: { sql: string; args: unknown[] }[] = [];
  const tx = {
    $executeRaw: jest.fn(async (strings: TemplateStringsArray, ...args: unknown[]) => {
      inserts.push({ sql: strings.join("?"), args });
      return 1;
    }),
    $queryRaw: jest.fn(async () => []),
  };
  const service = new GeneratedCatalogService({ $executeRaw:tx.$executeRaw,$transaction: async (run: any) => run(tx) } as any);
  await expect(service.resolve({ id: "student", role: Role.STUDENT } as any, name)).rejects.toThrow();
  expect(inserts.some(row=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
}

describe("unverified fallback dimensions", () => {
  const original = process.env.GEMINI_API_KEY;
  const originalDir = process.env.COMPONENT_EVIDENCE_DIRECTORY;
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-only";
    process.env.COMPONENT_EVIDENCE_DIRECTORY=mkdtempSync(join(tmpdir(),'fallback-evidence-'));
    jest.spyOn(sources, "findEvidence").mockRejectedValue(new Error("grounding unavailable"));
  });
  afterEach(() => {
    process.env.GEMINI_API_KEY = original;
    if(originalDir===undefined) delete process.env.COMPONENT_EVIDENCE_DIRECTORY;else process.env.COMPONENT_EVIDENCE_DIRECTORY=originalDir;
    jest.restoreAllMocks();
  });

  it.each([
    ["silicone tubing", "tube", { width: 100, depth: 10, height: 10 }],
    ["jumper wires", "cable", { width: 100, depth: 5, height: 5 }],
  ])("puts the length of %s in width (X), not height", async (name, modelType, dimensionsMm) => {
    await rejectFallback(name);
    const definition = customPartDefinition({id:'fixture',name,spec:{category:'Passive & Input',boardSizeMm:{width:dimensionsMm.width,depth:dimensionsMm.depth},operatingVoltage:null,pins:[],physical:{modelType,dimensionsMm,color:'#222222',connectors:[]}}} as any);
    // customPartDefinition converts mm to scene units: the length lies along X.
    expect(definition.w).toBe(dimensionsMm.width / 20);
    expect(definition.h).toBe(dimensionsMm.height / 20);
    expect(definition.w).toBeGreaterThan(definition.h);
  });
});
