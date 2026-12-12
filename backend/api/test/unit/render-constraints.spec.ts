/**
 * Stress tests for the geometry contract shared by the backend and the production renderer, the
 * compiler's deterministic constraints, and transactional visual corrections. Synthetic inputs only.
 */
import { templateContactLayout, buildPlanRenderErrors, DEFAULT_PACKAGE_PITCH_MM } from '../../src/generated-catalog/render-constraints';
import { compileAssemblyDescription } from '../../src/generated-catalog/assembly-compiler';
import { normalizeCompactComponent } from '../../src/generated-catalog/compact-component';
import { publicationIntegrityErrors } from '../../src/generated-catalog/candidate-validation';
import { rotationXYZ } from '../../src/generated-catalog/assembly-transforms';
import { reviewLoop, candidateHash, type VisualReport, type Correction } from '../../src/generated-catalog/visual-review';

const NAME = 'Maker TEST-BOARD 1';
const sources: any = [{ index: 0, url: 'https://maker.example/datasheet.pdf', title: '', kind: 'pdf', tier: 'manufacturer' }];
const chip = (size: number[], position = [0, 2.35, 0], rotation = [0, 0, 0]) => ({ type: 'chip', size, position, rotation, shape: 'box', color: 'black' });
const assembly = (parts: any[] = [], plan: any[] = [], extra: any = {}) => ({
  size: [40, 6, 30], package: 'module',
  parts: [{ type: 'pcb', size: [40, 1.6, 30], position: [0, 0.8, 0], shape: 'box', color: 'green', material: 'pcb' }, ...parts],
  buildPlan: [{ builder: 'pcb', part: 0 }, ...plan],
  pins: [{ number: 1, name: 'VCC', kind: 'power', function: 'Power supply', source: 0, position: [-15, 1.6, 12] }],
  ...extra,
});
const normalize = (raw: unknown) => normalizeCompactComponent(raw, NAME, sources, { deferred: [] });
const accepted = (raw: unknown) => { const n = normalize(raw); if (!n.value) throw new Error(n.rejected.join('; ')); return n.value; };
const extents = (size: number[], rotation: number[]) => { const m = rotationXYZ(rotation as any); return [0, 1, 2].map(axis => m[axis]!.reduce((sum, v, j) => sum + Math.abs(v) * size[j]! / 2, 0)); };

describe('shared template contract (backend = renderer)', () => {
  const size = (width: number, height: number, depth: number) => ({ width, height, depth });
  it.each([
    ['soic 8 at 1.27 along a 5 mm body', 'soic', size(4, 1.5, 5), { pinCount: 8, pitchMm: 1.27 }, null],
    ['qfp 32 at 0.8', 'qfp', size(7, 1.4, 7), { pinCount: 32, pitchMm: 0.8 }, null],
    ['jst 4 at 1.0', 'jst', size(6.7, 3, 4.2), { pinCount: 4, pitchMm: 1 }, null],
    ['usb with its drawing layout', 'usb', size(8, 3, 6), {}, null],
    ['soic pitch longer than the body', 'soic', size(4, 1.5, 3), { pinCount: 8, pitchMm: 1.27 }, /Pin pitch exceeds package length/],
    ['odd soic pin count', 'soic', size(4, 1.5, 5), { pinCount: 7 }, /explicit valid pin count/],
    ['missing package pin count', 'dip', size(6, 3, 10), {}, /explicit valid pin count/],
    ['quad count not divisible by four', 'qfp', size(7, 1.4, 7), { pinCount: 30 }, /divisible by four/],
    ['qfn pitch beyond the body', 'qfn', size(3, 0.9, 3), { pinCount: 16, pitchMm: 2 }, /Pin pitch exceeds package dimensions/],
    ['zero pitch', 'soic', size(4, 1.5, 5), { pinCount: 8, pitchMm: 0 }, /Invalid package contact layout/],
    ['non-finite pitch', 'dip', size(6, 3, 10), { pinCount: 8, pitchMm: Number.NaN }, /Invalid package contact layout/],
    ['connector pitch beyond the housing', 'jst', size(4, 3, 4), { pinCount: 8, pitchMm: 1 }, /exceeds housing/],
    ['connector without contacts', 'jst', size(6, 3, 4), { pinCount: 0 }, /count is invalid/],
    ['degenerate body', 'soic', size(0, 1, 5), { pinCount: 8 }, /positive size/],
  ])('%s', (_label, template, body, parameters, error) => {
    const run = () => templateContactLayout(template as string, body as any, parameters as any);
    if (error) expect(run).toThrow(error as RegExp); else expect(run()!.contacts.every(p => p.every(Number.isFinite))).toBe(true);
  });
  it('draws the existing default pitch unchanged and never adjusts it to fit', () => {
    expect(templateContactLayout('sot', { width: 2, height: 1, depth: 3 }, { pinCount: 6 })!.pitch).toBe(DEFAULT_PACKAGE_PITCH_MM);
    expect(() => templateContactLayout('sot', { width: 1.4, height: 1, depth: 2 }, { pinCount: 6 })).toThrow(/Pin pitch exceeds package length/);
  });
});

describe('compiler constraints', () => {
  it('aligns an unmapped dual-row package with its long side, keeping the same physical box', () => {
    for (const rotation of [[0, 0, 0], [0, 30, 0], [0, -90, 0]]) {
      const raw = assembly([chip([5, 1.5, 3], [0, 2.35, 0], rotation)], [{ builder: 'chip', part: 1, template: 'soic', parameters: { pinCount: 8, pitchMm: 1.27 } }]);
      const compiled = compileAssemblyDescription(raw);
      expect(compiled.errors).toEqual([]);
      const part = compiled.description.parts[1];
      expect(part.size).toEqual([3, 1.5, 5]);
      extents(part.size, part.rotation).forEach((v, i) => expect(v).toBeCloseTo(extents([5, 1.5, 3], rotation)[i]!, 9));
      expect(buildPlanRenderErrors(accepted(compiled.description).engineering as any)).toEqual([]);
    }
  });
  it('never turns a package whose contacts carry an electrical mapping; its contradiction stays an error', () => {
    const raw = assembly([chip([5, 1.5, 3])], [{ builder: 'chip', part: 1, template: 'soic', parameters: { pinCount: 8, pitchMm: 1.27 } }]);
    raw.pins.push({ number: 2, name: 'OUT', kind: 'digital', function: 'Output', source: 0, part: 1, contactIndex: 0, mappingOrientation: 'part-local', mappingSource: 0 } as any);
    for (const options of [{}, { deferFit: true, cosmeticTemplateFallback: true }]) {
      const compiled = compileAssemblyDescription(raw, options);
      expect(compiled.description?.parts?.[1]?.size ?? raw.parts[1]!.size).toEqual([5, 1.5, 3]);
      expect(compiled.errors.join()).toMatch(/Pin pitch exceeds package length/);
    }
  });
  it('never defers an unrenderable template; only extracted, unmapped templates fall back to the plain builder', () => {
    const raw = assembly([chip([1.4, 1, 2])], [{ builder: 'chip', part: 1, template: 'sot', parameters: { pinCount: 6 } }]);
    const deferred: string[] = [];
    expect(normalizeCompactComponent(raw, NAME, sources, { deferred }).rejected.join()).toMatch(/Pin pitch exceeds package length/);
    expect(deferred).toEqual([]);
    const fallback = compileAssemblyDescription(raw, { deferFit: true, cosmeticTemplateFallback: true });
    expect(fallback.description.buildPlan[1]).toEqual({ builder: 'chip', part: 1 });
    expect(fallback.diagnostics.join()).toContain('drawn with the plain chip builder');
  });
  it('rejects attachment points that the renderer cannot place', () => {
    const raw = assembly([chip([4, 1.5, 5])], [{ builder: 'chip', part: 1, parent: 0, anchor: 'top', position: [30, 0, 0] }]);
    expect(normalize(raw).rejected.join()).toMatch(/Attachment point outside PCB|outside/);
  });
  it('rejects invalid parameters, rotations and vectors before rendering', () => {
    expect(normalize(assembly([chip([4, 1.5, 5])], [{ builder: 'chip', part: 1, template: 'soic', parameters: { pinCount: 8, pitchMm: 50 } }])).value).toBeNull();
    expect(normalize(assembly([chip([4, 1.5, 5])], [{ builder: 'chip', part: 1, rotation: [0, Number.NaN, 0] }])).value).toBeNull();
    expect(normalize(assembly([chip([4, 1.5, 5])], [{ builder: 'chip', part: 7 }])).value).toBeNull();
    expect(normalize(assembly([chip([4, 1.5, 5])], [{ builder: 'chip', part: 1, template: 'warp-drive' }])).value).toBeNull();
  });
  it('keeps strict collision and blocked-hole validation for publication', () => {
    const raw = assembly([chip([4, 1.5, 5]), chip([4, 1.5, 5])], [{ builder: 'chip', part: 1, parent: 0 }, { builder: 'chip', part: 2, parent: 0 }]);
    expect(publicationIntegrityErrors(raw, accepted(raw).engineering).join()).toMatch(/Operations 1 and 2 intersect/);
    const holed = assembly([chip([4, 1.5, 5])], [{ builder: 'chip', part: 1, parent: 0 }]);
    holed.parts[0] = { ...holed.parts[0], cutouts: [{ kind: 'mounting', shape: 'cylinder', position: [0, 0, 0], diameter: 2.5 }] } as any;
    expect(publicationIntegrityErrors(holed, accepted(holed).engineering).join()).toMatch(/blocks PCB hole 0/);
  });
});

describe('transactional visual corrections', () => {
  const base = assembly([chip([4, 1.5, 5], [-8, 2.35, 0]), chip([4, 1.5, 5], [8, 2.35, 0])], [{ builder: 'chip', part: 1 }, { builder: 'chip', part: 2 }]);
  const report = (verdict: VisualReport['verdict'], corrections: Correction[] = []): VisualReport => ({ verdict, identity: 'MATCH', shape: 's', inventory: 'i', placement: 'p', connectors: 'c', materials: 'm', markings: 'k', uncertainty: 'synthetic', issues: verdict === 'PASS' ? [] : [{ severity: 'major', description: 'synthetic', evidence: 'REFERENCE 1' }], corrections });
  const c = (correction: Partial<Correction>): Correction => ({ action: 'set', part: 1, evidence: 'REFERENCE 1', ...correction } as Correction);
  const run = (reports: VisualReport[], options: { render?: (candidate: any) => Promise<any>; history?: any[] } = {}) => {
    const rendered: unknown[] = [], cycles: VisualReport[] = [], rejected: string[] = []; let reviews = 0;
    const result = reviewLoop({ initial: base, maxCorrections: 1, history: options.history, normalize: accepted,
      render: async candidate => { rendered.push(candidate); return options.render ? options.render(candidate) : {} as any; },
      verify: async () => reports[reviews++]!, onCycle: (_c, _r, _v, r) => { cycles.push(r); }, onRejected: (x, why) => rejected.push(`${x.part}.${x.field ?? x.action}: ${why}`) });
    return { result, rendered, cycles, rejected, reviews: () => reviews };
  };
  it('rejects malformed AI corrections and keeps every valid one', async () => {
    const malformed: Correction[] = [
      c({ field: 'color', valueJson: '"#1d1d1d"' }), c({ field: 'size', valueJson: '[4,1.5' }), c({ field: 'voltage', valueJson: '"5V"' }), c({ part: 40, field: 'color', valueJson: '"red"' }),
      c({ action: 'set-plan', part: 2, field: 'template', valueJson: '"soic"' }), c({ action: 'remove', part: 0 }), c({ action: 'add', part: 3, builder: 'warp', valueJson: '{}' }),
      c({ action: 'set-pin-evidence', part: 0, field: 'kind', valueJson: '"ground"', terminalId: 'pin-1', documentSource: 0, quote: 'invented' }), c({ action: 'set-markings', part: 0, valueJson: '[{"text":"","position":[0,0]}]' }),
    ];
    const r = run([report('NEEDS_CORRECTION', malformed), report('PASS')]);
    const out = await r.result;
    expect((out.raw as any).parts[1].color).toBe('#1d1d1d');
    expect(r.rejected).toHaveLength(malformed.length - 1);
    expect(r.cycles.map(x => x.verdict)).toEqual(['NEEDS_CORRECTION', 'PASS']);
  });
  it('keeps the last renderable candidate when the renderer refuses a correction', async () => {
    const r = run([report('NEEDS_CORRECTION', [c({ field: 'color', valueJson: '"#202020"' }), c({ part: 2, field: 'color', valueJson: '"#ff0000"' })]), report('PASS')],
      { render: async candidate => { if (JSON.stringify(candidate).includes('#ff0000')) throw new Error('renderer refused'); return {}; } });
    const out = await r.result;
    expect((out.raw as any).parts[1].color).toBe('#202020');
    expect((out.raw as any).parts[2].color).toBe('black');
    expect(r.rejected.join()).toContain('renderer refused');
  });
  it('persists the paid report before failing when no correction can be rendered', async () => {
    const r = run([report('NEEDS_CORRECTION', [c({ field: 'color', valueJson: '"#ff0000"' })])], { render: async candidate => { if (JSON.stringify(candidate).includes('#ff0000')) throw new Error('renderer refused'); return {}; } });
    await expect(r.result).rejects.toThrow('No visual correction produced a renderable candidate');
    expect(r.cycles).toHaveLength(1);
    expect(r.reviews()).toBe(1);
  });
  it('fails without a paid review when corrections do not change the candidate', async () => {
    const r = run([report('NEEDS_CORRECTION', [c({ field: 'color', valueJson: '"black"' })]), report('PASS')]);
    await expect(r.result).rejects.toThrow('repeated or did not change');
    expect(r.reviews()).toBe(1);
  });
  it('resumes a saved history without repeating any paid review', async () => {
    const passed = run([], { history: [{ raw: base, report: report('PASS') }] });
    await expect(passed.result).resolves.toMatchObject({ raw: base });
    expect(passed.reviews()).toBe(0); expect(passed.rendered).toHaveLength(1);
    const insufficient = run([], { history: [{ raw: base, report: { ...report('INSUFFICIENT_EVIDENCE'), identity: 'UNKNOWN' } }] });
    await expect(insufficient.result).rejects.toThrow('insufficient evidence');
    expect(insufficient.reviews()).toBe(0);
    const corrected = run([report('PASS')], { history: [{ raw: base, report: report('NEEDS_CORRECTION', [c({ field: 'color', valueJson: '"#303030"' })]) }] });
    const out = await corrected.result;
    expect(corrected.reviews()).toBe(1);
    expect(candidateHash(out.raw)).not.toBe(candidateHash(base));
  });
});
