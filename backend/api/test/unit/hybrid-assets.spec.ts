/**
 * Sprint 6 Part 2: hybrid 3D models. Offline only: no network, no provider requests.
 * Real assets are the curated KiCad conversions in assets/component-models; Gemini
 * answers are fixtures and are labelled as such.
 */
import { ApiError } from "@google/genai";
import { NotFoundException } from "@nestjs/common";
import { mkdtempSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import * as ai from "../../src/suggest/aiEngine";
import { generateStructured, AiSuggestionError } from "../../src/suggest/aiEngine";
import { geminiSchemaIssues, providerErrorDetails, sanitizeGeminiSchema, schemaComplexity } from "../../src/suggest/gemini-request";
import { parsePackage } from "../../src/component-assets/package-spec";
import { readGlb, writeGlb, AssetFormatError } from "../../src/component-assets/glb";
import { mapPackageTerminals, Z_UP_TO_Y_UP } from "../../src/component-assets/terminal-mapping";
import { transformPositions, type MeshGroup } from "../../src/component-assets/mesh";
import { ASSET_DIRECTORY, applyPackageAsset, assetBytes, clearAssetCache, loadAssetManifest, selectPackageAsset } from "../../src/component-assets/asset-catalog";
import { ASSET_PROVIDERS } from "../../src/component-assets/asset-sources";
import { validatePinTable, terminalsFromPinTable } from "../../src/generated-catalog/pin-table";
import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { GeneratedCatalogController } from "../../src/generated-catalog/generated-catalog.module";
import * as sources from "../../src/generated-catalog/technical-sources";
import * as pdf from "../../src/generated-catalog/pdf-evidence";
import { createHash } from 'node:crypto';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
import * as review from '../../src/generated-catalog/visual-review';
import { validateEngineeringModel, type EngineeringModel } from "../../src/generated-catalog/engineering-model";
import { Role } from "../../src/common/security/identity";
import { engineering, extraction, geminiResponse, terminal } from "../helpers/component-extraction";

// Runtime-imported assets go to an empty temporary directory during these tests.
process.env.COMPONENT_ASSETS_ROOT = mkdtempSync(join(tmpdir(), "labassist-assets-"));

// ------------------------------------------------------------------ helpers
const dark: [number, number, number] = [0.019, 0.018, 0.018];
const metal: [number, number, number] = [0.645, 0.638, 0.572];
/** Axis-aligned box mesh (8 vertices, 12 triangles) in a Z-up source frame. */
function box(min: [number, number, number], max: [number, number, number]) {
  const [a, b, c] = min, [d, e, f] = max;
  const positions = [a, b, c, d, b, c, d, e, c, a, e, c, a, b, f, d, b, f, d, e, f, a, e, f];
  const indices = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0];
  return { positions, indices };
}
function group(name: string, color: [number, number, number], boxes: ReturnType<typeof box>[]): MeshGroup {
  const positions: number[] = [], indices: number[] = [];
  for (const b of boxes) {
    const base = positions.length / 3;
    positions.push(...b.positions);
    indices.push(...b.indices.map((i) => i + base));
  }
  return { name, color, metalness: 0, roughness: 1, positions: new Float32Array(positions), normals: null, indices: new Uint32Array(indices) };
}
/**
 * A KiCad-style DIP in its source frame (Z up, pin 1 at the origin, rows along -Y):
 * body above the board, leads going 3.3 mm through it.
 */
function kicadDip(pins = 8, options: { pitch?: number; rowSpacing?: number; drop?: number } = {}) {
  const pitch = options.pitch ?? 2.54, row = options.rowSpacing ?? 7.62, half = pins / 2;
  const leads = [];
  for (let i = 0; i < pins; i++) {
    if (i === options.drop) continue;
    const left = i < half;
    const x = left ? 0 : row;
    const y = -(left ? i : pins - 1 - i) * pitch;
    leads.push(box([x - 0.25, y - 0.25, -3.3], [x + 0.25, y + 0.25, 1.0]));
  }
  const length = (half - 1) * pitch + 2.2;
  const toYUp = (g: MeshGroup): MeshGroup => ({ ...g, positions: transformPositions(g.positions, Z_UP_TO_Y_UP) });
  return [
    toYUp(group("body", dark, [box([row / 2 - 3.175, -((half - 1) * pitch) / 2 - length / 2, 0.38], [row / 2 + 3.175, -((half - 1) * pitch) / 2 + length / 2, 3.68])])),
    toYUp(group("leads", metal, leads)),
  ];
}
const dip = parsePackage("PDIP-8")!;

// ------------------------------------------------------------------ Gemini request diagnostics
describe("Gemini request diagnosis (offline)", () => {
  it("rewrites nullable enums with a null value into documented anyOf branches", () => {
    const schema = { type: "object", properties: { kind: { type: ["string", "null"], enum: ["power", "ground", null] } }, required: ["kind"], additionalProperties: false };
    expect(geminiSchemaIssues(schema)).toEqual(["#/properties/kind: null enum value"]);
    const sent = sanitizeGeminiSchema(schema);
    expect(sent.properties.kind).toEqual({ anyOf: [{ type: "string", enum: ["power", "ground"] }, { type: "null" }] });
    expect(geminiSchemaIssues(sent)).toEqual([]);
  });

  it("sends the component extraction schema without undocumented constructs and records its size", async () => {
    const generateContent = jest.fn().mockRejectedValue(new Error("stop"));
    jest.spyOn(ai, "createAiClient").mockReturnValue({ models: { generateContent } } as any);
    jest.spyOn(pdf, "extractPdfSections").mockResolvedValue([]);
    const service = new GeneratedCatalogService({} as any) as any;
    await service.extractOnce("Maker TEST123", { documents: [], pages: [{ url: "https://maker.example/a", title: "a", text: "TEST123", tier: "manufacturer" }] }, "k", "model", 1000, {models:{generateContent}}, () => {}).catch(() => undefined);
    const schema = generateContent.mock.calls[0][0].config.responseJsonSchema;
    expect(geminiSchemaIssues(schema)).toEqual([]);
    expect(JSON.stringify(schema)).not.toContain("null]");
    expect(schemaComplexity(schema).properties).toBeGreaterThan(50);
    // Regression for the provider's "too many states for serving" rejection (live run
    // 2026-12-06: 225 properties, 217 enum values, anyOf branches): the request schema
    // stays well below that size and carries no anyOf branches or page numbers.
    expect(schemaComplexity(schema).properties).toBeLessThanOrEqual(195);
    expect(schemaComplexity(schema).enumValues).toBeLessThanOrEqual(200);
    expect(JSON.stringify(schema)).not.toMatch(/"anyOf"|"pageNumber"/);
    jest.restoreAllMocks();
  });

  it("keeps the provider's status code and message, with keys and query strings redacted", () => {
    const body = { error: { code: 400, status: "INVALID_ARGUMENT", message: "Request contains an invalid argument. key=AIzaSyA1234567890123456789012345 at https://x.test/?key=secret", details: [{ "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations: [{ field: "generation_config.response_json_schema", description: "too many states" }] }] } };
    const details = providerErrorDetails(new ApiError({ message: `got status: 400 Bad Request. ${JSON.stringify(body)}`, status: 400 }), "secret");
    expect(details).toMatchObject({ httpStatus: 400, providerStatus: "INVALID_ARGUMENT", detailTypes: ["type.googleapis.com/google.rpc.BadRequest"], fieldViolations: [{ field: "generation_config.response_json_schema", description: "too many states" }] });
    expect(details!.message).not.toMatch(/AIza|secret/);
    expect(providerErrorDetails(new Error("plain"))).toBeNull();
  });

  it("attaches provider details to the thrown error and never retries a 400 locally", async () => {
    const error = new ApiError({ message: JSON.stringify({ error: { code: 400, status: "INVALID_ARGUMENT", message: "Unable to process input image." } }), status: 400 });
    const generateContent = jest.fn().mockRejectedValue(error);
    const thrown = await generateStructured({ client: { models: { generateContent } } as any, model: "m", timeoutMs: 1000 }, { feature: "t", system: "s", contents: "x", schema: { type: "object", properties: {}, required: [] }, validate: () => ({}) }).catch((e) => e);
    expect(thrown).toBeInstanceOf(AiSuggestionError);
    expect(thrown.reason).toBe("bad-request");
    expect(thrown.provider).toMatchObject({ httpStatus: 400, providerStatus: "INVALID_ARGUMENT", message: "Unable to process input image." });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("rejects an oversized inline payload or an invalid schema before any provider request", async () => {
    const generateContent = jest.fn();
    const call = { client: { models: { generateContent } } as any, model: "m", timeoutMs: 1000 };
    const big = "A".repeat(19 * 1024 * 1024);
    await expect(generateStructured(call, { feature: "t", system: "s", contents: [{ role: "user", parts: [{ inlineData: { mimeType: "application/pdf", data: big } }] }], schema: { type: "object", properties: {}, required: [] }, validate: () => ({}) })).rejects.toMatchObject({ reason: "bad-request" });
    await expect(generateStructured(call, { feature: "t", system: "s", contents: "x", schema: { type: "object", properties: { a: { type: "string", enum: [] } }, required: ["a"] }, validate: () => ({}) })).rejects.toMatchObject({ reason: "bad-request" });
    expect(generateContent).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------ package standards
describe("package designations", () => {
  it.each([
    ["PDIP-8", "DIP", 8],
    ["8-PDIP", "DIP", 8],
    ["R-PDIP-T8", "DIP", 8],
    ["DIP14", "DIP", 14],
    ["SOIC-8", "SOIC", 8],
    ["SO-8", "SOIC", 8],
    ["TO-92", "TO92", 3],
    ["1x4 pin header 2.54 mm", "HEADER", 4],
    ["TSSOP-14", "TSSOP", 14],
  ])("%s is %s with %d pins", (text, family, pins) => {
    expect(parsePackage(text)).toMatchObject({ family, pins });
  });
  it.each(["PDIP", "HTSSOP-14", "SOIC-8 wide 7.5mm", "DIP-8 breakout board", "DIP-8 socket", "CDIP-8", "TO-92L", "QFN-16", "Arduino Nano"])("%s selects no standard package", (text) => {
    expect(parsePackage(text)).toBeNull();
  });
});

// ------------------------------------------------------------------ GLB security
describe("GLB writer and strict reader", () => {
  const sample = () => writeGlb([{ ...group("body:0", dark, [box([0, 0, 0], [1, 1, 1])]) }, { ...group("terminal:1", metal, [box([2, 0, 0], [3, 1, 1])]) }]);
  const tamper = (mutate: (json: any) => void) => {
    const glb = sample();
    const length = glb.readUInt32LE(12);
    const json = JSON.parse(glb.subarray(20, 20 + length).toString("utf8"));
    mutate(json);
    const text = Buffer.from(JSON.stringify(json));
    const padded = Buffer.concat([text, Buffer.alloc(((text.length + 3) & ~3) - text.length, 0x20)]);
    const bin = glb.subarray(20 + length);
    const header = Buffer.alloc(20);
    header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(20 + padded.length + bin.length, 8); header.writeUInt32LE(padded.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
    return Buffer.concat([header, padded, bin]);
  };
  it("round-trips millimetre geometry through metres without double scaling", () => {
    const parsed = readGlb(sample());
    expect(parsed.nodes.map((n) => n.name)).toEqual(["body:0", "terminal:1"]);
    expect(Math.max(...parsed.nodes[1]!.positionsMm)).toBeCloseTo(3, 4);
  });
  it.each([
    ["external buffer URI", (j: any) => { j.buffers[0].uri = "https://evil.test/a.bin"; }],
    ["textures", (j: any) => { j.images = [{ uri: "https://evil.test/a.png" }]; }],
    ["required extensions", (j: any) => { j.extensionsRequired = ["KHR_draco_mesh_compression"]; }],
    ["node transforms", (j: any) => { j.nodes[0].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }],
    ["unexpected node names", (j: any) => { j.nodes[0].name = "../../etc"; }],
    ["out-of-range buffer views", (j: any) => { j.bufferViews[0].byteOffset = 1e9; }],
  ])("rejects %s", (_label, mutate) => {
    expect(() => readGlb(tamper(mutate))).toThrow(AssetFormatError);
  });
  it("rejects non-GLB bytes and oversized files", () => {
    expect(() => readGlb(Buffer.from("ISO-10303-21; not a glb file at all, really"))).toThrow(AssetFormatError);
    expect(() => readGlb(Buffer.alloc(4_000_001))).toThrow(AssetFormatError);
  });
});

// ------------------------------------------------------------------ terminal mapping
describe("automatic terminal mapping from mesh geometry", () => {
  const map = (groups: MeshGroup[], spec = dip) => mapPackageTerminals({ groups, spec, pinOne: { rule: "cad-origin", footprintXZ: [0, 0], reference: "test" }, boardPlaneY: 0 });
  it("numbers leads counter-clockwise from pin 1, using each lead's own coordinates", () => {
    const result = map(kicadDip());
    expect(result.status).toBe("MAPPED");
    expect(result.measurements).toMatchObject({ pitchMm: 2.54, rowSpacingMm: 7.62, seatingPlaneMm: 3.3 });
    const p = result.terminals.map((t) => [t.number, Math.round(t.positionMm.x * 100) / 100, Math.sign(t.positionMm.z), t.exit]);
    expect(p).toEqual([[1, -3.81, 1, "+z"], [2, -1.27, 1, "+z"], [3, 1.27, 1, "+z"], [4, 3.81, 1, "+z"], [5, 3.81, -1, "-z"], [6, 1.27, -1, "-z"], [7, -1.27, -1, "-z"], [8, -3.81, -1, "-z"]]);
    // The attachment point is on the lead, below the body, and the part rests on y = 0.
    for (const t of result.terminals) {
      expect(t.positionMm.y).toBeGreaterThan(0);
      expect(t.positionMm.y).toBeLessThan(3.68);
    }
    expect(result.groups.map((g) => g.name)).toEqual(["body:0", ...Array.from({ length: 8 }, (_, i) => `terminal:${i + 1}`)]);
  });
  it("does not depend on mesh order: shuffled leads map to the same numbers", () => {
    const [body, leads] = kicadDip();
    const tris = leads!.indices.length / 3;
    const order = Array.from({ length: tris / 12 }, (_, i) => i).reverse();
    const indices = new Uint32Array(order.flatMap((lead) => [...leads!.indices.subarray(lead * 36, lead * 36 + 36)]));
    const result = map([body!, { ...leads!, indices }]);
    expect(result.terminals.map((t) => Math.round(t.positionMm.x * 100) / 100)).toEqual([-3.81, -1.27, 1.27, 3.81, 3.81, 1.27, -1.27, -3.81]);
  });
  it("fails or stays ambiguous instead of guessing", () => {
    expect(map(kicadDip(8, { drop: 3 })).status).toBe("FAILED"); // 7 leads for an 8-pin package
    expect(map(kicadDip(8, { pitch: 2.0 })).status).toBe("AMBIGUOUS"); // wrong pitch
    expect(map(kicadDip(8, { rowSpacing: 15.24 })).status).toBe("AMBIGUOUS"); // a wide DIP is another package
    const offset = mapPackageTerminals({ groups: kicadDip(), spec: dip, pinOne: { rule: "cad-origin", footprintXZ: [1.27, 1.27], reference: "test" } });
    expect(offset.status).toBe("AMBIGUOUS"); // pin 1 not identifiable
    expect(map(kicadDip(), parsePackage("SOIC-8")!).status).not.toBe("MAPPED");
  });
});

// ------------------------------------------------------------------ curated real assets
describe("curated KiCad package assets", () => {
  beforeEach(() => clearAssetCache());
  it("lists only permitted, checksum-verified, fully mapped assets", () => {
    const { entries, rejected } = loadAssetManifest();
    expect(rejected).toEqual([]);
    expect(entries.map((e) => e.package).sort()).toEqual(["PDIP-8", "PinHeader-1x4-2.54mm", "SOIC-8", "TO-92"]);
    for (const entry of entries) {
      expect(ASSET_PROVIDERS.find((p) => p.id === entry.source.provider)?.automatedRetrieval).toBe(true);
      expect(entry.license.spdx).toBe("CC-BY-SA-4.0");
      expect(entry.source.revision).toMatch(/^[0-9a-f]{40}$/);
      expect(entry.fidelity).toBe("package-level");
    }
  });
  it("places every mapped terminal on its own lead mesh in the real PDIP-8 model", () => {
    const entry = loadAssetManifest().entries.find((e) => e.package === "PDIP-8")!;
    expect(entry.mapping.pinOneMarker).toBe("agrees");
    const nodes = readGlb(readFileSync(join(ASSET_DIRECTORY, `${entry.sha256}.glb`))).nodes;
    for (const t of entry.terminals) {
      const lead = nodes.find((n) => n.name === t.node)!;
      const axis = (a: number) => [...lead.positionsMm].filter((_, i) => i % 3 === a);
      for (const [a, value] of [[0, t.positionMm.x], [1, t.positionMm.y], [2, t.positionMm.z]] as const) {
        expect(value).toBeGreaterThanOrEqual(Math.min(...axis(a)) - 0.02);
        expect(value).toBeLessThanOrEqual(Math.max(...axis(a)) + 0.02);
      }
    }
    const xs = entry.terminals.map((t) => t.positionMm.x);
    expect(xs.slice(0, 4).map((x, i) => (i ? x - xs[i - 1]! : 0)).slice(1).every((d) => Math.abs(d - 2.54) < 0.02)).toBe(true);
    // Body within the TI P (R-PDIP-T8) drawing: 9.02-10.60 x 6.10-6.60 mm, seated height <= 5.08 mm.
    expect(entry.measurements.body).toMatchObject({ lengthMm: expect.any(Number) });
    const body = entry.measurements.body!;
    expect(body.lengthMm).toBeGreaterThanOrEqual(9.02);
    expect(body.lengthMm).toBeLessThanOrEqual(10.6);
    expect(body.widthMm).toBeGreaterThanOrEqual(6.1);
    expect(body.widthMm).toBeLessThanOrEqual(6.6);
    expect(body.seatedHeightMm!).toBeLessThanOrEqual(5.08);
  });
  it("serves only manifest assets by checksum", () => {
    const entry = loadAssetManifest().entries[0]!;
    expect(assetBytes(entry.sha256)!.length).toBe(entry.bytes);
    expect(assetBytes("0".repeat(64))).toBeNull();
    expect(assetBytes("../manifest")).toBeNull();
    const controller = new GeneratedCatalogController({} as any, {} as any);
    expect(controller.asset(`${entry.sha256}.glb`)).toBeDefined();
    for (const name of ["../manifest.json", `${entry.sha256.toUpperCase()}.glb`, `${entry.sha256}.json`, "%2e%2e%2fmanifest.json"])
      expect(() => controller.asset(name)).toThrow(NotFoundException);
  });
});

// ------------------------------------------------------------------ selection and application
const ctx = { sources: [{ index: 0, url: "https://www.ti.com/lit/ds/symlink/lm393.pdf", title: "LM393 datasheet", kind: "pdf" as const, tier: "manufacturer" as const }], rejectedImageSourceIndices: [], canonicalName: "Texas Instruments LM393P", manufacturer: "Texas Instruments", modelNumber: "LM393P" };
function model(packageType: string | null, terminals: unknown[] = [], dims: [number, number, number] | null = [9.81, 5.08, 6.35]): EngineeringModel {
  const raw = engineering({ terminals, dimensions: dims ? { status: "DOCUMENTED", sourceIndex: 0 } : undefined });
  (raw.identity as any).packageType = packageType;
  if (dims) Object.assign(raw.dimensions, { width: { valueMm: dims[0], evidence: { status: "DOCUMENTED", sourceIndex: 0 } }, height: { valueMm: dims[1], evidence: { status: "DOCUMENTED", sourceIndex: 0 } }, depth: { valueMm: dims[2], evidence: { status: "DOCUMENTED", sourceIndex: 0 } } });
  return validateEngineeringModel(raw, ctx).value!;
}
/** Test expectation (from the TI datasheet, page 5), not production data. */
const LM393_EXPECTED = ["1OUT", "1IN-", "1IN+", "GND", "2IN+", "2IN-", "2OUT", "VCC"];
const documentedLm393 = () => LM393_EXPECTED.map((name, i) => terminal(name, { id: `t${i}`, number: i + 1, kind: name === "GND" ? "ground" : name === "VCC" ? "power" : name.includes("OUT") ? "digital" : "analog", direction: name.includes("OUT") ? "out" : name.includes("IN") ? "in" : null, function: `${name} (documented)`, terminalType: "dip-lead", geometryEvidence: { status: "DOCUMENTED", sourceIndex: 0 }, electricalEvidence: { status: "DOCUMENTED", sourceIndex: 0 } }));

describe("package asset selection and terminal application", () => {
  it("selects the PDIP-8 model only for a matching documented package", () => {
    expect(selectPackageAsset(model("PDIP-8")).entry?.package).toBe("PDIP-8");
    expect(selectPackageAsset(model("SOIC-8", [], [4.9, 1.75, 3.9])).entry?.package).toBe("SOIC-8");
    expect(selectPackageAsset(model("PDIP-14")).reason).toMatch(/No validated ready-made model/);
    expect(selectPackageAsset(model(null)).entry).toBeNull();
    expect(selectPackageAsset(model("PDIP-8", [], [25, 5, 18])).reason).toMatch(/does not match/);
    expect(selectPackageAsset(model("PDIP-8", [], [9.81, 2.0, 6.35])).reason).toMatch(/taller/);
  });
  it("moves documented terminals onto the mesh leads by physical number and keeps their electrical data", () => {
    const base = model("PDIP-8", documentedLm393());
    const applied = applyPackageAsset(base, selectPackageAsset(base), 0);
    expect(applied.applied).toBe(true);
    const asset = (applied.engineering as any).asset;
    expect(asset).toMatchObject({ fidelity: "package-level", uri: expect.stringMatching(/^\/v1\/catalog\/assets\/[0-9a-f]{64}\.glb$/), license: { spdx: "CC-BY-SA-4.0" } });
    for (const t of applied.engineering.terminals) {
      const mapped = asset.terminals.find((m: any) => m.number === t.number);
      expect(t.positionMm).toEqual(mapped.positionMm);
      expect(t.geometryEvidence.status).toBe("DERIVED");
    }
    expect(applied.engineering.terminals.map((t) => [t.number, t.name, t.wireable])).toEqual(LM393_EXPECTED.map((n, i) => [i + 1, n, true]));
    expect(applied.engineering.terminals.map((t) => t.id)).toEqual(base.terminals.map((t) => t.id));
  });
  it("adds undocumented leads as connectable but electrically unconfirmed", () => {
    const base = model("PDIP-8");
    const applied = applyPackageAsset(base, selectPackageAsset(base), 0);
    expect(applied.engineering.terminals.map((t) => [t.id, t.number, t.kind, t.wireable])).toEqual(Array.from({ length: 8 }, (_, i) => [`pin-${i + 1}`, i + 1, null, false]));
  });
  it("leaves the model procedural when a documented terminal cannot be placed", () => {
    const base = model("PDIP-8", [...documentedLm393().slice(0, 7), terminal("EXTRA", { id: "x", number: 9, kind: "power", function: "x", geometryEvidence: { status: "DOCUMENTED", sourceIndex: 0 }, electricalEvidence: { status: "DOCUMENTED", sourceIndex: 0 } })]);
    const applied = applyPackageAsset(base, selectPackageAsset(base), 0);
    expect(applied.applied).toBe(false);
    expect((applied.engineering as any).asset).toBeUndefined();
  });
  it("keeps a pin number stated by the documented pin table even if the geometry citation is invalid", () => {
    // Shape of the live LM393P answer (2026-12-06): geometry cited a non-existent source.
    const raw = engineering({ terminals: [terminal("1OUT", { number: 1, kind: "digital", function: "Output", geometryEvidence: { status: "DERIVED", sourceIndex: 12 }, electricalEvidence: { status: "DOCUMENTED", sourceIndex: 0 } }), terminal("X", { number: 2, geometryEvidence: { status: "DERIVED", sourceIndex: 12 } })] });
    const t = validateEngineeringModel(raw, ctx).value!.terminals;
    expect(t.map((x) => [x.name, x.number, ["DOCUMENTED", "DERIVED"].includes(x.geometryEvidence.status)])).toEqual([["1OUT", 1, false], ["X", null, false]]);
  });
  it("validates a pin table: complete, unique and cited to the pages sent", () => {
    const pins = LM393_EXPECTED.map((name, i) => ({ number: i + 1, name, function: "f", kind: "analog", direction: "in", sourceIndex: 0, pageNumber: 5 }));
    expect(validatePinTable({ packageMatches: true, packageType: "PDIP-8", pins }, { expectedPins: 8, pages: [{ sourceIndex: 0, page: 5 }] }).value).toHaveLength(8);
    expect(validatePinTable({ packageMatches: true, packageType: "PDIP-8", pins: pins.slice(0, 7) }, { expectedPins: 8, pages: [{ sourceIndex: 0, page: 5 }] }).value).toBeNull();
    expect(validatePinTable({ packageMatches: true, packageType: "PDIP-8", pins: pins.map((p) => ({ ...p, pageNumber: 9 })) }, { expectedPins: 8, pages: [{ sourceIndex: 0, page: 5 }] }).value).toBeNull();
    expect(validatePinTable({ packageMatches: true, packageType: "PDIP-8", pins: pins.map((p, i) => ({ ...p, number: i ? p.number : 2 })) }, { expectedPins: 8, pages: [{ sourceIndex: 0, page: 5 }] }).value).toBeNull();
    const unknown = validatePinTable({ packageMatches: true, packageType: "PDIP-8", pins: pins.map((p) => ({ ...p, kind: "unknown" })) }, { expectedPins: 8, pages: [{ sourceIndex: 0, page: 5 }] }).value!;
    expect(terminalsFromPinTable(unknown, "PDIP-8", 0).every((t) => !t.wireable && t.electricalEvidence.status === "DOCUMENTED")).toBe(true);
    expect(terminalsFromPinTable(unknown, "SOIC-8", 0).every((t) => t.geometryEvidence.status === "UNKNOWN")).toBe(true);
  });
});

// ------------------------------------------------------------------ end-to-end service (fixtures)
describe("hybrid generation (Gemini answers are fixtures)", () => {
  const evidence = {
    documents: [{ url: "https://www.ti.com/lit/ds/symlink/lm393.pdf", title: "LM393 datasheet", format: "PDF" as const, data: "JVBERi0xLjQ=", tier: "manufacturer" as const }],
  };
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9xoAAAAASUVORK5CYII=";
  let inserts: { sql: string; args: unknown[] }[];
  let generateContent: jest.Mock;
  const service = () => {const execute=jest.fn(async (s:TemplateStringsArray,...args:unknown[])=>{inserts.push({sql:s.join('?'),args});return 1;});return new GeneratedCatalogService({$executeRaw:execute,$transaction: async (run: any) => run({ $executeRaw:execute, $queryRaw: jest.fn(async () => []) }) } as any);};
  const stored = () => JSON.parse(inserts.find((r) => r.sql.includes("INSERT INTO labassist_student.catalog_models"))!.args[3] as string);
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-only";
    inserts = [];
    generateContent = jest.fn();
    jest.spyOn(ai, "createAiClient").mockReturnValue({ models: { generateContent } } as any);
    const bytes=Buffer.from(png,'base64');
    jest.spyOn(sources, "findEvidence").mockResolvedValue({ ...evidence,images:[{url:'https://example.test/model.png',mimeType:'image/png',data:png,sha256:createHash('sha256').update(bytes).digest('hex')}] });
    jest.spyOn(pdf, "extractPdfSections").mockResolvedValue([{ url: evidence.documents[0]!.url, page: 5, purpose: "pinout", text: "Pin Configuration and Functions, 8-pin PDIP top view", imageData: png }, { url: evidence.documents[0]!.url, page: 14, purpose: "mechanical", text: "P (R-PDIP-T8) plastic dual-in-line", imageData: png }]);
    process.env.COMPONENT_EVIDENCE_DIRECTORY=mkdtempSync(join(tmpdir(),'hybrid-evidence-'));
    jest.spyOn(renderer,'renderCandidate').mockResolvedValue({top:png,bottom:png,front:png,rear:png,left:png,right:png,perspective:png});
    jest.spyOn(renderer,'validateLabCandidate').mockResolvedValue({terminalCount:8,rotations:4,serialized:true} as any);
    jest.spyOn(review,'verifyVisualCandidate').mockResolvedValue({identity:'MATCH',shape:'ok',inventory:'ok',placement:'ok',connectors:'ok',materials:'ok',markings:'ok',uncertainty:'fixture',verdict:'PASS',issues:[],corrections:[]});
  });
  afterEach(() => {delete process.env.COMPONENT_EVIDENCE_DIRECTORY;jest.restoreAllMocks();});
  const mainAnswer = () => {
    const raw=structuredClone(require('../fixtures/compact-rich-geometry.json'));raw.package='PDIP-8';
    raw.pins=LM393_EXPECTED.map((name,i)=>({number:i+1,name,function:`${name} documented`,kind:name==='GND'?'ground':name==='VCC'?'power':name.includes('OUT')?'digital':'analog',source:0}));
    raw.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3,count:3,step:[3,0,0]},{builder:'femaleHeader',part:4}];
    return geminiResponse(raw);
  };
  const pinTable = () => geminiResponse({ packageMatches: true, packageType: "PDIP-8", pins: LM393_EXPECTED.map((name, i) => ({ number: i + 1, name, function: `${name} documented`, kind: name === "GND" ? "ground" : name === "VCC" ? "power" : name.includes("OUT") ? "digital" : "analog", direction: name.includes("OUT") ? "out" : name.includes("IN") ? "in" : "unknown", sourceIndex: 0, pageNumber: 5 })) });

  it("never enables PDIP package terminals without an independently verified contact frame", async () => {
    generateContent.mockResolvedValueOnce(mainAnswer()).mockResolvedValueOnce(pinTable());
    await expect(service().resolve({ id: "s", role: Role.STUDENT } as any, "Texas Instruments LM393P")).resolves.toMatchObject({ generated: true });
    const published = JSON.parse(String(inserts.find((row:any)=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))!.args[3])); expect(published.verification).toBe('PARTIALLY_VERIFIED'); expect(published.engineering.terminals.some((t: any) => t.wireable)).toBe(false);
  });

  it("blocks unverified package terminals before attempting lab validation", async () => {
    generateContent.mockResolvedValueOnce(mainAnswer());
    jest.mocked(renderer.validateLabCandidate).mockRejectedValueOnce(new Error('Terminal ID not mapped uniquely'));
    await expect(service().resolve({ id: "s", role: Role.STUDENT } as any, "Texas Instruments LM393P")).resolves.toMatchObject({ generated: true });
    // No terminal is enabled, so lab terminal validation is never attempted.
    expect(renderer.validateLabCandidate).not.toHaveBeenCalled();
    expect(JSON.parse(String(inserts.find((row:any)=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))!.args[3])).engineering.terminals.some((t: any) => t.wireable)).toBe(false);
  });
});
