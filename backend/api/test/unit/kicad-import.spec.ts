/**
 * Automatic KiCad model import (Sprint 6 Part 2). The download is mocked with an
 * unmodified KiCad STEP fixture; conversion runs in the real isolated worker.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { importKicadPackageAsset, kicadCandidates } from "../../src/component-assets/kicad-import";
import { assetBytes, clearAssetCache, loadAssetManifest } from "../../src/component-assets/asset-catalog";
import { parsePackage } from "../../src/component-assets/package-spec";
import * as sources from "../../src/generated-catalog/technical-sources";
import * as ai from "../../src/suggest/aiEngine";
import * as pdf from "../../src/generated-catalog/pdf-evidence";
import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import { engineering, extraction, geminiResponse, terminal } from "../helpers/component-extraction";
import { createHash } from 'node:crypto';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
import * as review from '../../src/generated-catalog/visual-review';

const step = readFileSync(join(__dirname, "../fixtures/kicad/TO-92_Inline.step"));
const download = (body: Buffer) => jest.fn(async (url: string) => ({ url, type: "application/octet-stream", body }));
const fresh = () => mkdtempSync(join(tmpdir(), "labassist-kicad-"));

describe("KiCad model discovery and import", () => {
  afterEach(() => clearAssetCache());
  it("derives library paths from the package standard, not from part names", () => {
    expect(kicadCandidates(parsePackage("PDIP-14")!)).toEqual(["Package_DIP.3dshapes/DIP-14_W7.62mm.step"]);
    expect(kicadCandidates(parsePackage("SOIC-16")!)).toEqual(["Package_SO.3dshapes/SOIC-16_3.9x9.9mm_P1.27mm.step"]);
    expect(kicadCandidates(parsePackage("TSSOP-20")!)).toEqual(["Package_SO.3dshapes/TSSOP-20_4.4x6.5mm_P0.65mm.step"]);
    expect(kicadCandidates(parsePackage("1x6 pin header 2.54mm")!)).toEqual(["Connector_PinHeader_2.54mm.3dshapes/PinHeader_1x06_P2.54mm_Vertical.step"]);
    expect(kicadCandidates(parsePackage("TO-92")!)).toEqual(["Package_TO_SOT_THT.3dshapes/TO-92_Inline.step"]);
  });

  it("downloads by pinned revision, converts in a worker, maps and stores a verified asset", async () => {
    const directory = fresh();
    const fetch = download(step);
    const result = await importKicadPackageAsset(parsePackage("TO-92")!, { deadline: Date.now() + 60000, download: fetch, directory });
    expect(fetch.mock.calls[0]![0]).toMatch(/^https:\/\/gitlab\.com\/api\/v4\/projects\/kicad%2Flibraries%2Fkicad-packages3D\/repository\/files\/Package_TO_SOT_THT\.3dshapes%2FTO-92_Inline\.step\/raw\?ref=[0-9a-f]{40}$/);
    expect(result.entry).toMatchObject({ package: "TO-92", fidelity: "package-level", license: { spdx: "CC-BY-SA-4.0" }, mapping: { status: "MAPPED" } });
    expect(result.entry!.terminals.map((t) => t.number)).toEqual([1, 2, 3]);
    expect(result.entry!.source.originalBytes).toBe(step.length);
    expect(readdirSync(directory).sort()).toEqual([`${result.entry!.sha256}.glb`, `${result.entry!.sha256}.json`]);
    const loaded = loadAssetManifest([directory]);
    expect(loaded.entries.map((e) => e.sha256)).toEqual([result.entry!.sha256]);
    expect(assetBytes(result.entry!.sha256, [directory])!.length).toBe(result.entry!.bytes);
  }, 60000);

  it("refuses unavailable files, non-STEP bytes and models whose mapping does not fit, storing nothing", async () => {
    const directory = fresh();
    const missing = jest.fn(async () => { throw new Error("Source unavailable"); });
    expect((await importKicadPackageAsset(parsePackage("PDIP-14")!, { deadline: Date.now() + 30000, download: missing, directory })).entry).toBeNull();
    expect((await importKicadPackageAsset(parsePackage("TO-92")!, { deadline: Date.now() + 30000, download: download(Buffer.from("<html>not found</html>")), directory })).reason).toMatch(/not a STEP file/);
    // A TO-92 file offered for a 1x3 header (2.54 mm pitch) does not map.
    const wrong = await importKicadPackageAsset(parsePackage("1x3 pin header 2.54mm")!, { deadline: Date.now() + 60000, download: download(step), directory });
    expect(wrong.entry).toBeNull();
    expect(wrong.attempts[0]!.outcome).toMatch(/^mapping (AMBIGUOUS|FAILED)/);
    expect(existsSync(directory) ? readdirSync(directory).filter((f) => !f.startsWith(".")) : []).toEqual([]);
  }, 90000);

  it("imports the model during Generate when the documented package has none stored, then reuses it", async () => {
    process.env.COMPONENT_ASSETS_ROOT = fresh();
    // No curated models: the TO-92 model must be discovered and imported.
    process.env.COMPONENT_CURATED_ASSETS_ROOT = fresh();
    process.env.COMPONENT_EVIDENCE_DIRECTORY = fresh();
    process.env.GEMINI_API_KEY = "test-only";
    const fetch = jest.spyOn(sources, "publicResource").mockImplementation(download(step) as any);
    const image=Buffer.from('test-image'),data=image.toString('base64');
    jest.spyOn(sources, "findEvidence").mockResolvedValue({ documents: [{ url: "https://maker.example/lm35.pdf", title: "LM35 datasheet", format: "PDF", data: "JVBERi0xLjQ=", tier: "manufacturer" }],images:[{url:'https://maker.example/lm35.png',mimeType:'image/png',data,sha256:createHash('sha256').update(image).digest('hex')}] } as any);
    jest.spyOn(pdf, "extractPdfSections").mockResolvedValue([]);
    const e = engineering({ terminals: ["+VS", "VOUT", "GND"].map((name, i) => terminal(name, { id: `t${i}`, number: i + 1, kind: name === "GND" ? "ground" : name === "+VS" ? "power" : "analog", function: name, geometryEvidence: { status: "DOCUMENTED", sourceIndex: 0 }, electricalEvidence: { status: "DOCUMENTED", sourceIndex: 0 } })) });
    (e.identity as any).packageType = "TO-92";
    const compact=structuredClone(require('../fixtures/compact-rich-geometry.json'));compact.package='TO-92';
    compact.pins=['+VS','VOUT','GND'].map((name,i)=>({number:i+1,name,kind:name==='GND'?'ground':name==='+VS'?'power':'analog',function:name,source:0}));
    compact.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3,count:3,step:[3,0,0]},{builder:'femaleHeader',part:4}];
    const generateContent = jest.fn().mockResolvedValue(geminiResponse(compact));
    jest.spyOn(ai, "createAiClient").mockReturnValue({ models: { generateContent } } as any);
    jest.spyOn(renderer,'renderCandidate').mockResolvedValue({top:data,bottom:data,front:data,rear:data,left:data,right:data,perspective:data});
    jest.spyOn(renderer,'validateLabCandidate').mockResolvedValue({terminalCount:3,rotations:4,serialized:true} as any);
    jest.spyOn(review,'verifyVisualCandidate').mockResolvedValue({identity:'MATCH',shape:'ok',inventory:'ok',placement:'ok',connectors:'ok',materials:'ok',markings:'ok',uncertainty:'fixture',verdict:'PASS',issues:[],corrections:[]});
    const inserts: { sql: string; args: unknown[] }[] = [];
    const execute=jest.fn(async(s:TemplateStringsArray,...args:unknown[])=>{inserts.push({sql:s.join('?'),args});return 1;});
    const service = new GeneratedCatalogService({ $executeRaw:execute,$transaction: async (run: any) => run({ $executeRaw:execute, $queryRaw: jest.fn(async () => []) }) } as any);
    // Unverified mapping: published partially verified, with no terminal enabled for wiring.
    await expect(service.resolve({ id: "s", role: Role.STUDENT } as any, "Texas Instruments LM35DZ")).resolves.toMatchObject({ generated: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    const published = JSON.parse(String(inserts.find((row:any)=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))!.args[3])); expect(published.verification).toBe('PARTIALLY_VERIFIED'); expect(published.engineering.terminals.some((t: any) => t.wireable)).toBe(false);
    // A second component in the same package reuses the stored model without downloading.
    clearAssetCache();
    inserts.length = 0;
    generateContent.mockResolvedValue(geminiResponse(compact));
    await expect(service.resolve({ id: "s", role: Role.STUDENT } as any, "onsemi 2N3904")).resolves.toMatchObject({ generated: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    delete process.env.COMPONENT_CURATED_ASSETS_ROOT;
    delete process.env.COMPONENT_EVIDENCE_DIRECTORY;
    jest.restoreAllMocks();
  }, 120000);
});
