/**
 * Publication policy for unresolved visual reviews: the saved real reviews of attempts 5 and 6, and
 * synthetic negative cases across component families in which a visual difference must block.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assessUnresolvedReview, engineeringChange } from '../../src/generated-catalog/visual-policy';
import { printedLabel } from '../../src/generated-catalog/compact-component';
import { reviewLoop, type Correction, type VisualReport } from '../../src/generated-catalog/visual-review';

const fixtures = resolve(__dirname, '../fixtures');
const attempt6 = JSON.parse(readFileSync(resolve(fixtures, 'openai-bme280-attempt6-checkpoint.json'), 'utf8')).checkpoint;
const report = (issues: any[], corrections: Correction[] = [], extra: Partial<VisualReport> = {}): VisualReport => ({ verdict: 'NEEDS_CORRECTION', identity: 'MATCH', shape: 's', inventory: 'i', placement: 'p', connectors: 'c', materials: 'm', markings: 'k', uncertainty: 'synthetic', issues, corrections, ...extra });
const issue = (description: string, severity = 'major', category?: string) => ({ severity, description, evidence: 'REFERENCE 1', ...(category ? { category } : {}) });
const c = (correction: Partial<Correction>): Correction => ({ action: 'set', part: 1, evidence: 'REFERENCE 1', ...correction } as Correction);
// Generic families: a module with a mapped header, an IC package, a connector and a capacitor.
const family = {
  parts: [{ type: 'pcb', size: [30, 1.6, 20], position: [0, 0.8, 0], rotation: [0, 0, 0] }, { type: 'header', size: [10, 8, 2.5], position: [0, 5, 8], rotation: [0, 0, 0] }, { type: 'ic', size: [4, 1.5, 5], position: [0, 2.35, 0], rotation: [0, 0, 0] }, { type: 'connector', size: [6, 3, 4], position: [-10, 3.1, 0], rotation: [0, 90, 0] }],
  buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'maleHeader', part: 1 }, { builder: 'chip', part: 2, template: 'soic', parameters: { pinCount: 8, pitchMm: 1.27 } }, { builder: 'box', part: 3, template: 'jst', parameters: { pinCount: 4, pitchMm: 1 } }],
  pins: [{ name: 'VCC', part: 1, contactIndex: 0 }, { name: 'SDA', part: 3, contactIndex: 1 }],
};

describe('saved real reviews', () => {
  it('attempt 6 review 2: every remaining difference is cosmetic, so the reviewed candidate may publish', () => {
    const [, second] = attempt6.history;
    const assessment = assessUnresolvedReview(second.report, second.raw);
    expect(assessment.blocking).toEqual([]);
    expect(assessment.publishable).toBe(true);
    expect(assessment.cosmetic).toHaveLength(second.report.issues.length);
    // The connector rotations it proposes are the ones the candidate already has.
    expect(second.report.corrections.filter((x: Correction) => x.field === 'rotation').map((x: Correction) => engineeringChange(second.raw, x))).toEqual([null, null]);
  });
  it('attempt 5 review 1 proposed real geometry changes, so it could never have published unresolved', () => {
    const [first] = attempt6.history;
    const assessment = assessUnresolvedReview(first.report, first.raw);
    expect(assessment.publishable).toBe(false);
    expect(assessment.blocking.join()).toMatch(/reviewer would change part \d+ (size|plan (position|count|step))/);
  });
});

describe('negative cases: visual differences that must block publication', () => {
  it.each([
    ['identity not confirmed', report([issue('Board colour differs')], [], { identity: 'UNKNOWN' }), /identity unknown/],
    ['a critical issue', report([issue('Board colour differs', 'critical')]), /critical issue/],
    ['wrong header pin order', report([issue('The header pin order is reversed relative to the silkscreen')]), /issue concerns pin order/],
    ['missing connector', report([issue('A missing connector on the left edge')]), /issue concerns missing connector/],
    ['an engineering category', report([issue('Board corners differ', 'major', 'dimensions')]), /dimensions issue/],
    ['a package moved', report([issue('IC sits too far left')], [c({ part: 2, field: 'position', valueJson: '[3,2.35,0]' })]), /change part 2 position/],
    ['a connector turned', report([issue('Socket faces inward')], [c({ action: 'set-plan', part: 3, field: 'rotation', valueJson: '[0,-90,0]' })]), /change part 3 plan rotation/],
    ['a resized board', report([issue('Board looks small')], [c({ part: 0, field: 'size', valueJson: '[32,1.6,20]' })]), /change part 0 size/],
    ['a template on an electrically mapped connector', report([issue('Housing lacks roof')], [c({ action: 'set-plan', part: 3, field: 'template', valueJson: '"usb"' })]), /change part 3 plan template/],
    ['an added component body', report([issue('Capacitor missing from photo comparison')], [c({ action: 'add', part: 4, builder: 'cylinder', valueJson: '{"size":[5,7,5],"position":[8,4,0]}' })]), /change added part 4/],
    ['a removed part', report([issue('Extra decoration')], [c({ action: 'remove', part: 2 })]), /removal of part 2/],
    ['a terminal edit', report([issue('Pad looks offset')], [c({ action: 'set-pin', part: 0, field: 'position', valueJson: '[1,1,1]' })]), /terminal 0 position/],
    ['an unreadable geometry correction', report([issue('Body proportions')], [c({ part: 2, field: 'size', valueJson: '[4,' })]), /change part 2 size/],
  ])('%s', (_label, r, pattern) => {
    const assessment = assessUnresolvedReview(r, family);
    expect(assessment.publishable).toBe(false);
    expect(assessment.blocking.join('; ')).toMatch(pattern as RegExp);
  });
  it('accepts purely cosmetic differences on any family, recording each one', () => {
    const r = report([issue('Housing colour is darker'), issue('Package leads not drawn', 'minor'), issue('Logo absent', 'minor', 'cosmetic')], [
      c({ part: 3, field: 'color', valueJson: '"#f0f0e8"' }), c({ action: 'set-plan', part: 2, field: 'template', valueJson: '"sot"' }), c({ action: 'set-markings', part: 0, valueJson: '[]' }),
      c({ action: 'add', part: 4, builder: 'ring', valueJson: '{"size":[2,0.03,2],"position":[5,1.62,5]}' }), c({ action: 'set-plan', part: 3, field: 'rotation', valueJson: '[0,90,0]' }),
    ]);
    const assessment = assessUnresolvedReview(r, family);
    expect(assessment).toMatchObject({ publishable: true, blocking: [] });
    expect(assessment.cosmetic).toHaveLength(3);
  });
});

describe('review loop with the policy', () => {
  const normalize = (raw: unknown) => raw;
  it('publishes the exact reviewed candidate when the saved final review is cosmetic-only, without any review request', async () => {
    let reviews = 0, renders = 0;
    const result = await reviewLoop({ initial: attempt6.initialRaw, history: attempt6.history, maxCorrections: 1, normalize, render: async () => { renders++; return {} as any; }, verify: async () => { reviews++; throw new Error('no review allowed'); }, assess: assessUnresolvedReview });
    expect(reviews).toBe(0); expect(renders).toBe(1);
    expect(result.raw).toEqual(attempt6.history[1].raw);
    expect(result.visualFidelity).toMatchObject({ status: 'APPROXIMATE', reportIndex: 1 });
  });
  it('still fails when the remaining differences affect engineering use', async () => {
    const history = [{ raw: family, report: report([issue('Socket faces inward')], [c({ action: 'set-plan', part: 3, field: 'rotation', valueJson: '[0,-90,0]' })]) }];
    await expect(reviewLoop({ initial: family, history, maxCorrections: 0, normalize, render: async () => ({} as any), verify: async () => { throw new Error('no review'); }, assess: assessUnresolvedReview })).rejects.toThrow(/affect engineering use: reviewer would change part 3 plan rotation/);
  });
});

describe('printed labels', () => {
  it.each([['103', '103'], ['U1', 'U1'], ['BME280', 'BME280'], ['10K 1%', '10K 1%'], ['Top solder-hole annuli', null], ['Left STEMMA QT', null], ['Vented Bosch BME280', null], ['', null]])('%s', (label, printed) => expect(printedLabel(label)).toBe(printed));
});
