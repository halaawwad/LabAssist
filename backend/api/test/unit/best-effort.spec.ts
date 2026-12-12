/**
 * Best-effort generation with graceful degradation: deterministic local fallbacks, and failure
 * scenarios through the service (missing photos, incomplete documentation, compiler, renderer,
 * visual review, provider and budget failures) across several component families.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { clearAssetCache } from '../../src/component-assets/asset-catalog';
import { documentedSize, envelope, evidenceSimplifiedDescription, provisionalFamily, provisionalSpec, simplificationLadder, withoutTemplates } from '../../src/generated-catalog/best-effort';
import { classifyPdfPage } from '../../src/generated-catalog/pdf-evidence';
import { canonicalSourceUrl, irrelevantImageUrl, hasExactIdentityEvidence } from '../../src/generated-catalog/technical-sources';
import { GeneratedCatalogService } from '../../src/generated-catalog/generated-catalog.service';
import { Role } from '../../src/common/security/identity';
import * as sources from '../../src/generated-catalog/technical-sources';
import * as ai from '../../src/suggest/aiEngine';
import * as pdf from '../../src/generated-catalog/pdf-evidence';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
import * as review from '../../src/generated-catalog/visual-review';
import { AiSuggestionError } from '../../src/suggest/aiEngine';

describe('deterministic local fallbacks', () => {
  it.each([
    ['Dimensions: 3.86 x 0.905 inches (L x W)', 98.044, 22.987, null],
    ['Board size: 25.4mm x 17.8mm', 25.4, 17.8, null],
    ['Size 60 x 20 x 10 mm', 60, 20, 10],
    ['Outline: 4,2 x 2,1 cm', 42, 21, null],
  ])('reads a documented size: %s', (text, length, width, height) => {
    const size = documentedSize(['unrelated', text])!;
    expect(size.lengthMm).toBeCloseTo(length as number, 2); expect(size.widthMm).toBeCloseTo(width as number, 2); expect(size.heightMm).toBe(height);
  });
  it.each(['Dimensions vary by revision', 'Size 3 x 4', 'Order 5 x 10 units', ''])('never guesses a size without a size word and unit: %s', text => expect(documentedSize([text])).toBeNull());
  it.each([
    ['Acme Capacitive Soil Moisture Sensor V2', 'Sensors', 'sensor'], ['Maker 1.3 inch OLED display SSD1306', 'Displays & LEDs', 'display'],
    ['Acme ESP32 DevKit V1', 'Microcontrollers', 'pcb'], ['Acme L298N motor driver', 'Motor Drivers', 'pcb'],
    ['Acme 5V DC water pump P10', 'Actuators', 'generic'], ['Acme widget X100', 'Passive & Input', 'generic'],
  ])('labels a provisional %s by family only', (name, category, type) => expect(provisionalFamily(name)).toEqual({ category, modelType: type }));
  it('builds a provisional body from documented size, with no terminals and explicit disclosures', () => {
    const { spec, notes } = provisionalSpec('Acme Capacitive Soil Moisture Sensor V2', ['Specification Dimensions: 3.86 x 0.905 inches (L x W)']);
    expect(spec.pins).toEqual([]); expect(spec.physical!.dimensionsMm.width).toBeCloseTo(98.04, 1); expect(spec.physical!.dimensionsMm.depth).toBeCloseTo(22.99, 1);
    expect(notes.join(' ')).toMatch(/Provisional representation.*Overall size from documentation.*height estimated.*No terminals are offered/);
    const estimated = provisionalSpec('Acme widget X100', []);
    expect(estimated.spec.pins).toEqual([]); expect(estimated.notes.join(' ')).toContain('Overall size estimated');
  });
  const module = { parts: [{ type: 'pcb', size: [30, 1.6, 20], position: [0, 0.8, 0] }, { type: 'ic', size: [4, 1.5, 5], position: [0, 2.35, 0] }, { type: 'connector', size: [6, 3, 4], position: [-10, 3.1, 0] }],
    buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'chip', part: 1, parent: 0, template: 'soic', parameters: { pinCount: 8 } }, { builder: 'box', part: 2, parent: 0, template: 'jst', parameters: { pinCount: 3 } }],
    pins: [{ name: 'VCC', part: 2, contactIndex: 0, mappingOrientation: 'part-local', mappingSource: 0 }, { name: 'GND', position: [5, 1.6, 8] }] };
  it('builds an evidence-based simplified model only from documented size and one complete pin table', () => {
    const texts = ['Board size: 30 x 15 mm'];
    const row = (number: number, name: string, pageNumber = 2, sourceIndex = 0) => ({ number, name, sourceIndex, pageNumber, description: '' });
    const model = evidenceSimplifiedDescription('Acme Sensor SEN500', texts, [row(1, 'VCC'), row(2, 'GND'), row(3, 'OUT')]);
    expect(model.pins.map((p: any) => p.name)).toEqual(['VCC', 'GND', 'OUT']);
    expect(model.pins.every((p: any) => p.kind === undefined)).toBe(true);
    expect(model.parts[0].size).toEqual([30, 1.6, 15]);
    expect(evidenceSimplifiedDescription('Acme Sensor SEN500', [], [row(1, 'VCC'), row(2, 'GND')])).toBeNull();
    expect(evidenceSimplifiedDescription('Acme Sensor SEN500', texts, [row(1, 'VCC'), row(3, 'OUT')])).toBeNull();
    expect(evidenceSimplifiedDescription('Acme Sensor SEN500', texts, [row(1, 'Features', 1), row(2, 'Applications', 4)])).toBeNull();
    expect(evidenceSimplifiedDescription('Acme Sensor SEN500', texts, [row(1, 'VCC')])).toBeNull();
  });
  it('simplifies geometry step by step without touching documented terminal data', () => {
    const stripped = withoutTemplates(module);
    expect(stripped.buildPlan.some((op: any) => op.template)).toBe(false);
    expect(stripped.pins).toEqual(module.pins);
    const outline = envelope(stripped);
    expect(outline.parts).toHaveLength(1); expect(outline.buildPlan).toEqual([{ builder: 'pcb', part: 0 }]);
    // A contact mapped to a removed part loses only that mapping; names and explicit positions stay.
    expect(outline.pins[0]).toEqual({ name: 'VCC' }); expect(outline.pins[1]).toEqual({ name: 'GND', position: [5, 1.6, 8] });
    expect(simplificationLadder(module).map(step => step.level)).toEqual(['without-templates', 'envelope']);
  });
});

describe('evidence collection fixes', () => {
  it('classifies module datasheet specification and connection pages', () => {
    expect(classifyPdfPage('Specification\nOperating Voltage: 3.3 ~ 5.5 VDC\nInterface: PH2.0-3P\nDimensions: 3.86 x 0.905 inches (L x W)\nConnection Diagram')).not.toBeNull();
    expect(classifyPdfPage('Board size: 25.4mm x 17.8mm')?.purpose).toBe('mechanical');
    expect(classifyPdfPage('Calibration code: void loop() { analogRead(0); }')).toBeNull();
  });
  it('rejects site-wide share images and canonicalises tracked URLs', () => {
    expect(irrelevantImageUrl('https://wiki.example.com/images/dfrobot_wiki_socialmedia_og_image.png')).toBe(true);
    expect(irrelevantImageUrl('https://cdn.example.com/site/og-image.jpg')).toBe(true);
    expect(irrelevantImageUrl('https://shop.example.com/SEN100_Main_01.jpg')).toBe(false);
    expect(canonicalSourceUrl('https://a.example/x.pdf?utm_source=openai#page=1')).toBe('https://a.example/x.pdf');
  });
  it('requires a source naming the exact product before any paid extraction', () => {
    expect(hasExactIdentityEvidence('Acme Sensor SEN100', { documents: [], pages: [{ url: 'https://acme.example/sen100', title: 'Acme SEN100', text: 'Acme Sensor SEN100 details', tier: 'manufacturer' }] } as any)).toBe(true);
    expect(hasExactIdentityEvidence('Acme Sensor SEN100', { documents: [], pages: [{ url: 'https://acme.example/shop', title: 'Shop', text: 'Many sensors', tier: 'other' }] } as any)).toBe(false);
  });
});

describe('service: best effort across failure scenarios', () => {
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
  const model = () => JSON.parse(String(inserts.find(row => row.sql.includes('INSERT INTO labassist_student.catalog_models'))!.args[3]));
  const reply = (value: unknown) => ({ text: JSON.stringify(value), candidates: [{ finishReason: 'STOP' }] });
  const evidence = (name: string, extra: any = {}) => ({ documents: [], pages: [{ url: `https://maker.example/${name.split(' ').pop()!.toLowerCase()}`, title: name, text: `${name} specification. Dimensions: 40 x 20 mm. Pinout VCC GND.`, tier: 'manufacturer' }], images: [photo], ...extra });
  // Families: a sensor breakout, a motor driver with a templated package, a display module.
  const breakout = { size: [25, 4, 18], parts: [{ type: 'pcb', size: [25, 1.6, 18], position: [0, 0.8, 0], color: 'blue', cutouts: [-10, 10].map(x => ({ kind: 'hole', shape: 'cylinder', diameter: 2.5, position: [x, 0, 7] })) }, { type: 'ic', size: [3, 1, 3], position: [0, 2.1, 0] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'chip', part: 1 }], pins: [] };
  const driver = { size: [40, 8, 40], parts: [{ type: 'pcb', size: [40, 1.6, 40], position: [0, 0.8, 0], color: 'red', cutouts: [-17, 17].map(x => ({ kind: 'hole', shape: 'cylinder', diameter: 3, position: [x, 0, 17] })) }, { type: 'ic', size: [10, 3, 22], position: [0, 3.1, 0] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'chip', part: 1, template: 'dip', parameters: { pinCount: 16, pitchMm: 2.54 } }], pins: [] };
  const pass = { identity: 'MATCH', shape: 'ok', inventory: 'ok', placement: 'ok', connectors: 'ok', materials: 'ok', markings: 'ok', uncertainty: 'synthetic', verdict: 'PASS', issues: [], corrections: [] };
  beforeEach(() => { process.env.GEMINI_API_KEY = 'test-only'; inserts = []; output = jest.fn(); jest.spyOn(ai, 'createAiClient').mockReturnValue({ models: { generateContent: output } } as any); jest.spyOn(pdf, 'extractPdfSections').mockResolvedValue([]); });
  afterEach(() => { if (original === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = original; jest.restoreAllMocks(); });

  it('renderer failure on detailed geometry: the simplified model is published, partially verified', async () => {
    jest.spyOn(sources, 'findEvidence').mockResolvedValue(evidence('Acme Driver DRV100') as any);
    jest.spyOn(renderer, 'renderCandidate').mockImplementation(async (definition: any) => { if (definition.engineering?.buildPlan?.some((op: any) => op.template)) throw new Error('renderer refused template'); return views as any; });
    jest.spyOn(review, 'verifyVisualCandidate').mockResolvedValue(pass as any);
    output.mockResolvedValue(reply(driver));
    await expect(service().resolve(actor, 'Acme Driver DRV100')).resolves.toMatchObject({ generated: true });
    const m = model();
    expect(m.verification).toBe('PARTIALLY_VERIFIED'); expect(m.engineering.buildPlan.some((op: any) => op.template)).toBe(false);
    expect(m.generation.missingInformation.join(' ')).toContain('simplified model (without-templates)');
  });
  it('compiler-level failure: an envelope without positioned terminals is featureless and never published', async () => {
    jest.spyOn(sources, 'findEvidence').mockResolvedValue(evidence('Acme Sensor SEN200') as any);
    jest.spyOn(renderer, 'renderCandidate').mockImplementation(async (definition: any) => { if ((definition.engineering?.features ?? []).length) throw new Error('feature geometry failed'); return views as any; });
    jest.spyOn(review, 'verifyVisualCandidate').mockResolvedValue(pass as any);
    output.mockResolvedValue(reply(breakout));
    await expect(service().resolve(actor, 'Acme Sensor SEN200')).rejects.toThrow(/no placeholder was published/);
    expect(inserts.some(row => row.sql.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
  });
  it('visual review failure: the best reviewed candidate is kept, never a verified claim', async () => {
    jest.spyOn(sources, 'findEvidence').mockResolvedValue(evidence('Acme Sensor SEN300') as any);
    const render = jest.spyOn(renderer, 'renderCandidate').mockResolvedValue(views as any);
    jest.spyOn(review, 'verifyVisualCandidate').mockResolvedValue({ ...pass, verdict: 'NEEDS_CORRECTION', issues: [{ severity: 'major', description: 'The header pin order is reversed', evidence: 'REFERENCE 1' }] } as any);
    output.mockResolvedValue(reply(breakout));
    await expect(service().resolve(actor, 'Acme Sensor SEN300')).resolves.toMatchObject({ generated: true });
    expect(model().verification).toBe('PARTIALLY_VERIFIED'); expect(model().generation.missingInformation.join(' ')).toContain('visual review could not confirm the model');
    expect(render.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
  it('budget exhaustion and provider failure: no placeholder box is published, no further request', async () => {
    jest.spyOn(sources, 'findEvidence').mockResolvedValue(evidence('Acme Display OLED96') as any);
    output.mockRejectedValue(new AiSuggestionError('rate-limit'));
    await expect(service().resolve(actor, 'Acme Display OLED96')).rejects.toThrow(/no placeholder was published/);
    expect(inserts.some(row => row.sql.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
    expect(output).toHaveBeenCalledTimes(1);
  });
  // Recovery before failure: provider unavailable, yet the component is still modelled from what is documented.
  const datasheet = { url: 'https://maker.example/sen400.pdf', title: 'SEN400 datasheet', format: 'PDF', data: 'JVBERi0xLjQ=', tier: 'manufacturer' };
  const pinTable = { url: datasheet.url, page: 2, purpose: 'pinout', text: 'Pin  Name  Description\n1 VCC Supply input 3.3-5V\n2 GND Ground reference\n3 SDA I2C data line\n4 SCL I2C clock line' };
  it('recovers a failed generation with an evidence-based simplified model: documented size and pin names, no wiring', async () => {
    jest.spyOn(sources, 'findEvidence').mockResolvedValue(evidence('Acme Sensor SEN400', { documents: [datasheet] }) as any);
    jest.spyOn(pdf, 'extractPdfSections').mockResolvedValue([pinTable] as any);
    jest.spyOn(renderer, 'renderCandidate').mockResolvedValue(views as any);
    output.mockRejectedValue(new AiSuggestionError('rate-limit'));
    await expect(service().resolve(actor, 'Acme Sensor SEN400')).resolves.toMatchObject({ generated: true });
    const m = model();
    expect(m.verification).toBe('PARTIALLY_VERIFIED');
    expect(m.engineering.terminals.map((t: any) => t.name)).toEqual(['VCC', 'GND', 'SDA', 'SCL']);
    expect(m.engineering.terminals.some((t: any) => t.wireable)).toBe(false);
    expect(m.engineering.buildPlan.some((op: any) => op.count === 4)).toBe(true);
    expect(m.engineering.dimensions.width.valueMm).toBe(40);
    expect(m.generation.missingInformation.join(' ')).toContain('Simplified model built from the documented dimensions and pin list');
    expect(output).toHaveBeenCalledTimes(1);
  });
  it('recovers a failed generation with an exact manufacturer model of the same product only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'exact-assets-')), empty = mkdtempSync(join(tmpdir(), 'runtime-assets-'));
    const curated = JSON.parse(readFileSync(resolve(__dirname, '../../assets/component-models/manifest.json'), 'utf8')).assets[0];
    copyFileSync(resolve(__dirname, `../../assets/component-models/${curated.sha256}.glb`), join(dir, `${curated.sha256}.glb`));
    const entry = { ...curated, id: 'acme-brk100-exact', fidelity: 'manufacturer-exact', package: 'Acme Breakout BRK100 board', identity: { manufacturer: 'Acme', model: 'Breakout BRK100', revision: null }, boundsMm: { min: [-5.08, 0, -1.27], max: [5.08, 8.5, 1.27] } };
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ assets: [entry] }));
    const env = { curated: process.env.COMPONENT_CURATED_ASSETS_ROOT, runtime: process.env.COMPONENT_ASSETS_ROOT };
    process.env.COMPONENT_CURATED_ASSETS_ROOT = dir; process.env.COMPONENT_ASSETS_ROOT = empty; clearAssetCache();
    try {
      jest.spyOn(renderer, 'renderCandidate').mockResolvedValue(views as any);
      output.mockRejectedValue(new AiSuggestionError('rate-limit'));
      const page = (name: string) => ({ documents: [], pages: [{ url: 'https://maker.example/brk100', title: name, text: `${name} product page.`, tier: 'manufacturer' }], images: [photo] });
      jest.spyOn(sources, 'findEvidence').mockResolvedValue(page('Acme Breakout BRK100') as any);
      await expect(service().resolve(actor, 'Acme Breakout BRK100')).resolves.toMatchObject({ generated: true });
      const m = model();
      expect(m.engineering.asset).toMatchObject({ id: 'acme-brk100-exact', fidelity: 'manufacturer-exact', sha256: curated.sha256 });
      expect(m.engineering.terminals).toHaveLength(curated.terminals.length);
      expect(m.engineering.terminals.some((t: any) => t.wireable)).toBe(false);
      expect(m.generation.missingInformation.join(' ')).toContain('exact manufacturer model of this product');
      // Another maker's product with the same designation is never given this model.
      inserts = [];
      jest.spyOn(sources, 'findEvidence').mockResolvedValue(page('Zeta Breakout BRK100') as any);
      await expect(service().resolve(actor, 'Zeta Breakout BRK100')).rejects.toThrow(/no placeholder was published/);
      expect(inserts.some(row => row.sql.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
    } finally {
      if (env.curated === undefined) delete process.env.COMPONENT_CURATED_ASSETS_ROOT; else process.env.COMPONENT_CURATED_ASSETS_ROOT = env.curated;
      if (env.runtime === undefined) delete process.env.COMPONENT_ASSETS_ROOT; else process.env.COMPONENT_ASSETS_ROOT = env.runtime;
      clearAssetCache(); rmSync(dir, { recursive: true, force: true }); rmSync(empty, { recursive: true, force: true });
    }
  });
  it('configuration and identity errors are never hidden behind a fallback model', async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(service().resolve(actor, 'Acme Sensor SEN500')).rejects.toThrow('not configured');
    process.env.GEMINI_API_KEY = 'test-only';
    await expect(service().resolve(actor, 'mystery actuator')).rejects.toThrow('exact component identity');
    expect(inserts.some(row => row.sql.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
  });
});
