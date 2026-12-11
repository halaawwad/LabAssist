/**
 * Production-renderer parity: candidates of diverse component families accepted by the backend are
 * built and rendered by the real frontend verification renderer (bundled, headless Chromium), and
 * plans the backend contract rejects are rejected by the renderer with the same reason. Also replays
 * attempt 5's real first review against the production renderer. Offline: no provider is called.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderCandidate } from '../../src/generated-catalog/candidate-renderer';
import { normalizeCompactComponent } from '../../src/generated-catalog/compact-component';
import { compileAssemblyDescription } from '../../src/generated-catalog/assembly-compiler';
import { buildPlanRenderErrors } from '../../src/generated-catalog/render-constraints';
import { customPartDefinition } from '../../src/generated-catalog/aipm-parts';
import { withEngineering } from '../../src/generated-catalog/generated-catalog.service';
import { legacyReviewHistory, reviewLoop } from '../../src/generated-catalog/visual-review';

jest.setTimeout(900000);
const sources: any = [{ index: 0, url: 'https://maker.example/datasheet.pdf', title: '', kind: 'pdf', tier: 'manufacturer' }];
const part = (type: string, size: number[], position: number[], extra: any = {}) => ({ type, size, position, rotation: [0, 0, 0], shape: 'box', color: 'black', ...extra });
const board = (parts: any[], plan: any[], pcb: any = {}) => ({
  size: [40, 8, 30], package: 'module',
  parts: [{ type: 'pcb', size: [40, 1.6, 30], position: [0, 0.8, 0], shape: 'box', color: 'green', material: 'pcb', ...pcb }, ...parts],
  buildPlan: [{ builder: 'pcb', part: 0 }, ...plan],
  pins: [{ number: 1, name: 'VCC', kind: 'power', function: 'Power supply', source: 0, position: [-15, 1.6, 12] }],
});
const FAMILIES: [string, any][] = [
  ['header breakout', board([part('header', [15.24, 8.5, 2.54], [0, 5.85, 12], { rows: 1, columns: 6, pitch: 2.54 })], [{ builder: 'maleHeader', part: 1 }])],
  ['DIP timer', board([part('ic', [6.4, 3.3, 9.6], [0, 3.25, 0])], [{ builder: 'chip', part: 1, template: 'dip', parameters: { pinCount: 8, pitchMm: 2.54 } }])],
  ['SOIC described long-side-on-x, rotated', board([part('ic', [5, 1.5, 3.9], [-8, 2.35, 0], { rotation: [0, 20, 0] })], [{ builder: 'chip', part: 1, template: 'soic', parameters: { pinCount: 8, pitchMm: 1.27 } }])],
  ['SOT-23 regulator', board([part('ic', [2.9, 1.1, 1.6], [6, 2.15, -6])], [{ builder: 'chip', part: 1, template: 'sot', parameters: { pinCount: 5, pitchMm: 0.95 } }])],
  ['QFP microcontroller', board([part('ic', [7, 1.4, 7], [0, 2.3, 0])], [{ builder: 'chip', part: 1, template: 'qfp', parameters: { pinCount: 32, pitchMm: 0.8 } }])],
  ['QFN sensor', board([part('ic', [3, 0.9, 3], [10, 2.05, 5])], [{ builder: 'chip', part: 1, template: 'qfn', parameters: { pinCount: 16, pitchMm: 0.5 } }])],
  ['JST and USB connectors', board([part('connector', [6.7, 3, 4.2], [-14, 3.1, 0], { color: 'white' }), part('connector', [8, 3, 6], [14, 3.1, 0], { color: 'silver' })], [{ builder: 'box', part: 1, template: 'jst', parameters: { pinCount: 4, pitchMm: 1 } }, { builder: 'box', part: 2, template: 'usb' }])],
  ['sensor can and passives', board([part('sensor', [2.5, 0.95, 2.5], [0, 2.075, 0], { color: 'silver' }), part('resistor', [1.6, 0.45, 0.8], [5, 1.825, 5]), part('capacitor', [6.3, 7, 6.3], [-10, 5.1, -8])], [{ builder: 'chip', part: 1, template: 'sensor-can' }, { builder: 'smd', part: 2, template: 'smd-resistor' }, { builder: 'cylinder', part: 3, template: 'electrolytic' }])],
  ['polygon board with mounting holes', board([part('ic', [4, 1.5, 5], [0, 2.35, 0])], [{ builder: 'chip', part: 1 }], { shape: 'extrusion', outline: [[-20, -15], [20, -15], [20, 10], [10, 15], [-20, 15]], cutouts: [{ kind: 'mounting', shape: 'cylinder', position: [-17, 0, -12], diameter: 2.5 }] })],
];
const definitionOf = (label: string, value: any) => {
  const prepared = withEngineering({ partSpec: value.partSpec }, value.engineering);
  return { ...customPartDefinition({ id: `generated-parity-${label.replace(/\W+/g, '-').toLowerCase()}`, name: label, spec: prepared.partSpec } as any), spec: prepared.partSpec, engineering: prepared.engineering };
};
const accept = (raw: unknown, name = 'Maker PARITY-1', list = sources) => {
  const compiled = compileAssemblyDescription(raw, { deferFit: true, cosmeticTemplateFallback: true });
  const n = normalizeCompactComponent(compiled.description ?? raw, name, list, { deferred: [] });
  if (!n.value) throw new Error(n.rejected.join('; '));
  return n.value;
};

describe('production renderer parity', () => {
  it.each(FAMILIES)('renders the accepted %s', async (label, raw) => {
    const value = accept(raw);
    expect(buildPlanRenderErrors(value.engineering as any)).toEqual([]);
    const views = await renderCandidate(definitionOf(label, value), 60000);
    expect(Object.keys(views)).toEqual(expect.arrayContaining(['top', 'bottom', 'perspective']));
  });
  it.each([
    ['explicit pitch longer than the package', (plan: any[]) => { plan[1].template = 'soic'; plan[1].parameters = { pinCount: 8, pitchMm: 3.5 }; }],
    ['quad count not divisible by four', (plan: any[]) => { plan[1].template = 'qfn'; plan[1].parameters = { pinCount: 18, pitchMm: 0.5 }; }],
    ['connector pitch beyond its housing', (plan: any[]) => { plan[1].template = 'jst'; plan[1].parameters = { pinCount: 12, pitchMm: 1 }; }],
    ['anchor outside the board', (plan: any[]) => { plan[1].parent = 0; plan[1].anchor = 'top'; plan[1].position = [40, 0, 0]; }],
  ])('renderer rejects what the backend rejects: %s', async (label, mutate) => {
    const value: any = accept(FAMILIES[1]![1]);
    const tampered = structuredClone(value);
    mutate(tampered.engineering.buildPlan);
    const expected = buildPlanRenderErrors(tampered.engineering);
    expect(expected.length).toBeGreaterThan(0);
    await expect(renderCandidate(definitionOf(String(label), tampered), 60000)).rejects.toThrow(expected[0]!.replace(/[.*+?^${}()|[\]\\]/g, '.'));
  });
});

describe('attempt 5 against the production renderer', () => {
  const fixture = JSON.parse(readFileSync(resolve('test/fixtures/openai-bme280-attempt5-checkpoint.json'), 'utf8')).checkpoint;
  const name = 'Adafruit BME280 2652';
  const list = fixture.info.engineering.sources;
  const normalize = (raw: unknown) => { const n = normalizeCompactComponent(raw, name, list, { deferred: [] }); if (!n.value) throw new Error(n.rejected.join('; ')); return n.value; };
  it('applies the real first review transactionally and renders every accepted candidate', async () => {
    const history = legacyReviewHistory(fixture.initialRaw, fixture.reports, fixture.hashes, {}, normalize);
    expect(history).toHaveLength(1);
    const rejected: string[] = []; let renders = 0;
    const result = await reviewLoop({ initial: fixture.initialRaw, history, maxCorrections: 1, normalize,
      render: async candidate => { renders++; return renderCandidate(definitionOf('attempt-5', candidate), 60000); },
      // Synthetic stand-in for review 2, never requested live.
      verify: async () => ({ verdict: 'PASS', identity: 'MATCH', shape: 's', inventory: 'i', placement: 'p', connectors: 'c', materials: 'm', markings: 'k', uncertainty: 'synthetic', issues: [], corrections: [] } as any),
      onRejected: (c, why) => rejected.push(`${c.part}.${c.field}: ${why}`) });
    expect(renders).toBe(1);
    expect(rejected.every(line => line.startsWith('5.'))).toBe(true);
    const templates = (result.raw as any).buildPlan.filter((op: any) => ['sot', 'soic'].includes(op.template)).map((op: any) => op.part);
    expect(templates).toEqual([4, 6]);
  });
});
