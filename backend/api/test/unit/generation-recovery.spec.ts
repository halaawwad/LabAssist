/**
 * Regression for the live HC-SR04 failure (attempt 8): a complete, renderable extraction was rejected
 * because the extraction check validated the uncorrected response, and the rejected paid response was
 * then discarded, so the student received a generic box. Covered across several component families.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GeneratedCatalogService } from '../../src/generated-catalog/generated-catalog.service';
import { exactBuiltinPart, builtinParts } from '../../src/generated-catalog/builtin-catalog';
import { Role } from '../../src/common/security/identity';
import * as sources from '../../src/generated-catalog/technical-sources';
import * as ai from '../../src/suggest/aiEngine';
import * as pdf from '../../src/generated-catalog/pdf-evidence';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
import * as review from '../../src/generated-catalog/visual-review';

const original = process.env.GEMINI_API_KEY;
let inserts: { sql: string; args: unknown[] }[], output: jest.Mock;
const actor = { id: 'student', role: Role.STUDENT } as any;
const view = 'iVBORw0KGgo=', views = { top: view, bottom: view, front: view, rear: view, left: view, right: view, perspective: view };
const photo = { url: 'https://maker.example/unit-photo.png', mimeType: 'image/png', data: view, sha256: createHash('sha256').update(view, 'base64').digest('hex') };
const service = () => {
  const execute = jest.fn(async (sql: TemplateStringsArray, ...args: unknown[]) => { inserts.push({ sql: sql.join('?'), args }); return 1; });
  const tx = { $executeRaw: execute, $queryRaw: jest.fn(async () => []) };
  return new GeneratedCatalogService({ $executeRaw: execute, $transaction: async (fn: any) => fn(tx) } as any);
};
const published = () => JSON.parse(String(inserts.find(row => row.sql.includes('INSERT INTO labassist_student.catalog_models'))!.args[3]));
const attempts = () => JSON.parse(String(inserts.filter(row => row.sql.includes('UPDATE labassist_student.component_generation_attempts')).pop()!.args[2]));
const reply = (value: unknown) => ({ text: JSON.stringify(value), candidates: [{ finishReason: 'STOP' }] });
const evidence = (name: string) => ({ documents: [], pages: [{ url: `https://maker.example/${name.split(' ').pop()!.toLowerCase()}`, title: name, text: `${name} specification. Dimensions: 40 x 20 mm. Pinout VCC GND OUT.`, tier: 'manufacturer' }], images: [photo] });
const pass = { identity: 'MATCH', shape: 'ok', inventory: 'ok', placement: 'ok', connectors: 'ok', materials: 'ok', markings: 'ok', uncertainty: 'synthetic', verdict: 'PASS', issues: [], corrections: [] };
const holes = (xs: number[], z: number) => xs.map(x => ({ kind: 'hole', shape: 'cylinder', diameter: 2.5, position: [x, 0, z] }));
/** Board families, each with an unmapped package whose undocumented default pitch does not fit its body. */
const FAMILIES: [string, any][] = [
  ['Acme Ranging Sensor RS100', { size: [45, 15, 20], parts: [{ type: 'pcb', size: [45, 1.6, 20], position: [0, 0.8, 0], color: 'blue', cutouts: holes([-20, 20], 8) }, { type: 'transducer', size: [16, 12, 16], position: [-13, 7.6, 0] }, { type: 'ic', size: [8.6, 1.2, 4], position: [8, 2.2, 0] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'cylinder', part: 1 }, { builder: 'chip', part: 2, template: 'soic', parameters: { pinCount: 16 } }], pins: [] }],
  ['Acme Motor Driver MD200', { size: [40, 8, 40], parts: [{ type: 'pcb', size: [40, 1.6, 40], position: [0, 0.8, 0], color: 'red', cutouts: holes([-17, 17], 17) }, { type: 'ic', size: [2, 1, 1.6], position: [0, 2.1, 0] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'chip', part: 1, template: 'sot', parameters: { pinCount: 6 } }], pins: [] }],
  ['Acme Display Module DM300', { size: [30, 6, 30], parts: [{ type: 'pcb', size: [30, 1.6, 30], position: [0, 0.8, 0], color: 'black', cutouts: holes([-13, 13], 13) }, { type: 'display', size: [26, 1.5, 18], position: [0, 2.35, 2] }, { type: 'ic', size: [5, 1, 4], position: [0, 2.1, -12] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'box', part: 1 }, { builder: 'chip', part: 2, template: 'soic', parameters: { pinCount: 16 } }], pins: [] }],
];
beforeEach(() => { process.env.GEMINI_API_KEY = 'test-only'; inserts = []; output = jest.fn(); jest.spyOn(ai, 'createAiClient').mockReturnValue({ models: { generateContent: output } } as any); jest.spyOn(pdf, 'extractPdfSections').mockResolvedValue([]); jest.spyOn(renderer, 'renderCandidate').mockResolvedValue(views as any); });
afterEach(() => { if (original === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = original; jest.restoreAllMocks(); });

describe('the extraction check validates the corrected description (fix 1)', () => {
  it.each(FAMILIES)('%s: an unbuildable cosmetic template on an unmapped part is drawn plainly, not rejected', async (name, raw) => {
    jest.spyOn(sources, 'findEvidence').mockResolvedValue(evidence(name) as any);
    jest.spyOn(review, 'verifyVisualCandidate').mockResolvedValue(pass as any);
    output.mockResolvedValue(reply(raw));
    await expect(service().resolve(actor, name)).resolves.toMatchObject({ generated: true });
    const model = published();
    expect(model.verification).not.toBe('PROVISIONAL');
    expect(attempts().degradation?.stage).not.toBe('geometry-normalization');
    expect(model.engineering.features.length).toBe(raw.parts.length - 1);
    expect(model.engineering.buildPlan.filter((op: any) => op.template).length).toBe(0);
  });
});

describe('a rejected paid response is rebuilt, never discarded (fix 2)', () => {
  it.each(FAMILIES)('%s: a response the check rejects still yields its real geometry, partially verified, terminals disabled', async (name, raw) => {
    jest.spyOn(sources, 'findEvidence').mockResolvedValue(evidence(name) as any);
    // An electrically mapped part whose explicit pitch contradicts its body: a genuine error the check must reject.
    const broken = structuredClone(raw);
    broken.buildPlan[broken.buildPlan.length - 1].parameters = { pinCount: 16, pitchMm: 2.54 };
    broken.pins = [{ number: 1, name: 'VCC', kind: 'power', function: 'Supply', source: 0, part: broken.buildPlan.length - 1, contactIndex: 0, mappingOrientation: 'part-local', mappingSource: 0 }];
    output.mockResolvedValue(reply(broken));
    await expect(service().resolve(actor, name)).resolves.toMatchObject({ generated: true });
    expect(output).toHaveBeenCalledTimes(1);
    const model = published();
    expect(model.verification).toBe('PARTIALLY_VERIFIED');
    expect(model.engineering.features.length).toBe(raw.parts.length - 1);
    expect(model.engineering.terminals.some((t: any) => t.wireable)).toBe(false);
    expect(attempts().recoveredResponse).toBe(true);
    expect(model.generation.missingInformation.join(' ')).toContain('the AI description did not pass validation');
  });
  it('replays the saved live HC-SR04 extraction: full geometry, no generic box', async () => {
    const saved = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/openai-hcsr04-attempt8-extraction.json'), 'utf8'));
    jest.spyOn(sources, 'findEvidence').mockResolvedValue(evidence('Maker Ranging Module HCX04') as any);
    output.mockResolvedValue(reply(saved.response));
    jest.spyOn(review, 'verifyVisualCandidate').mockResolvedValue(pass as any);
    await expect(service().resolve(actor, 'Maker Ranging Module HCX04')).resolves.toMatchObject({ generated: true });
    const model = published();
    expect(model.verification).not.toBe('PROVISIONAL');
    expect(model.engineering.features.length).toBe(34);
    expect(model.engineering.terminals.map((t: any) => t.name).sort()).toEqual(['ECHO', 'GND', 'TRIG', 'VCC']);
  });
});

describe('existing built-in components are used before any generation (fix 3)', () => {
  it('loads the built-in lab catalog', () => expect(builtinParts().length).toBeGreaterThanOrEqual(50));
  it.each([['HC-SR04', 'hc_sr04'], ['HC-SR04 Ultrasonic Sensor', 'hc_sr04'], ['hc_sr04', 'hc_sr04'], ['hc-sr04 ultrasonic distance module', 'hc_sr04'], ['hc sr04', 'hc_sr04']])('%s matches exactly', (request, key) => expect(exactBuiltinPart(request)?.key).toBe(key));
  it.each(['HC-SR04P', 'hc sr04 ultrasonic module', 'Ultrasonic sensor', 'DFRobot Capacitive Soil Moisture Sensor SEN0193', 'Adafruit BME280 2652', 'HC-SR04 and DHT11 kit'])('%s never matches a different or ambiguous product', request => expect(exactBuiltinPart(request)).toBeNull());
  it('does not reuse a built-in with a different explicit package', () => {
    const part = { ...builtinParts()[0]!, name_en: 'NE555P DIP-8', key: 'ne555p-dip8', model: 'ne555p-dip8', definition: { ...builtinParts()[0]!.definition, name: 'NE555P DIP-8' } };
    expect(exactBuiltinPart('NE555P SOIC-8', [part])).toBeNull();
    expect(exactBuiltinPart('NE555P DIP-8', [part])?.key).toBe('ne555p-dip8');
  });
  it('answers an exact built-in request without discovery, provider calls or generation', async () => {
    const discover = jest.spyOn(sources, 'findEvidence');
    await expect(service().resolve(actor, 'HC-SR04 Ultrasonic Sensor')).resolves.toEqual({ key: 'hc_sr04', generated: false });
    expect(discover).not.toHaveBeenCalled(); expect(output).not.toHaveBeenCalled();
    expect(inserts.some(row => row.sql.includes('INSERT INTO labassist_student.catalog_parts'))).toBe(true);
    expect(inserts.filter(row => row.sql.includes('INSERT INTO labassist_student.catalog_pins'))).toHaveLength(4);
  });
});

describe('declared cylinders are drawn round (general geometry fix)', () => {
  it('compiles the saved HC-SR04 transducers, declared cylinders, as round cans instead of rectangular boxes', () => {
    const { compileAssemblyDescription } = require('../../src/generated-catalog/assembly-compiler');
    const saved = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/openai-hcsr04-attempt8-extraction.json'), 'utf8')).response;
    const compiled = compileAssemblyDescription(saved, { deferFit: true, cosmeticTemplateFallback: true });
    const transducers = compiled.description.buildPlan.filter((op: any) => /transducer/.test(compiled.description.parts[op.part].type));
    expect(transducers.map((op: any) => op.template)).toEqual(['round-can', 'round-can']);
  });
  it('turns a plain box declared cylindrical into the cylinder builder and leaves real boxes alone', () => {
    const { compileAssemblyDescription } = require('../../src/generated-catalog/assembly-compiler');
    const raw = { parts: [{ type: 'pcb', size: [20, 1.6, 20], position: [0, 0.8, 0] }, { type: 'capacitor', shape: 'cylinder', size: [6, 7, 6], position: [0, 5, 0] }, { type: 'relay', shape: 'box', size: [6, 7, 6], position: [6, 5, 0] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'box', part: 1 }, { builder: 'box', part: 2 }] };
    expect(compileAssemblyDescription(raw).description.buildPlan.map((op: any) => op.builder)).toEqual(['pcb', 'cylinder', 'box']);
  });
});
