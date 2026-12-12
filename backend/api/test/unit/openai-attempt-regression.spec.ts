/** Regression cases: every real OpenAI extraction response saved from the BME280 live attempts. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizeCompactComponent } from '../../src/generated-catalog/compact-component';
import { compileAssemblyDescription } from '../../src/generated-catalog/assembly-compiler';
import { buildPlanRenderErrors } from '../../src/generated-catalog/render-constraints';
import { legacyReviewHistory, reviewLoop } from '../../src/generated-catalog/visual-review';
import { structuralReadinessErrors } from '../../src/generated-catalog/candidate-validation';
import { applyDimensionCorrections } from '../../src/generated-catalog/pin-mapping-evidence';

const fixtures = resolve(__dirname, '../fixtures');
const { attempts } = JSON.parse(readFileSync(resolve(fixtures, 'openai-bme280-attempts.json'), 'utf8'));
const NAME = 'Adafruit BME280 2652';
// Source numbering of the reused evidence snapshot: 2 PDFs, 3 pages, then images.
const sources: any = [
  { index: 0, url: 'https://www.bosch-sensortec.com/bme280.pdf', title: '', kind: 'pdf', tier: 'manufacturer' },
  { index: 1, url: 'https://cdn-learn.adafruit.com/bme280.pdf', title: '', kind: 'pdf', tier: 'manufacturer' },
  ...[2, 3, 4].map(index => ({ index, url: `https://learn.adafruit.com/page-${index}`, title: '', kind: 'html', tier: 'manufacturer' })),
  ...[5, 6, 7, 8, 9].map(index => ({ index, url: `https://cdn-shop.adafruit.com/${index}.jpg`, title: '', kind: 'image', tier: 'manufacturer' })),
];
const inputs = { identity: NAME, documentaryText: { 1: 'Adafruit guide' }, renderedPages: [{ sourceIndex: 1, page: 36 }] };
/** Attempt 5's complete saved checkpoint: its two real pin-mapping readings and its real first review. */
const attempt5 = JSON.parse(readFileSync(resolve(fixtures, 'openai-bme280-attempt5-checkpoint.json'), 'utf8')).checkpoint;
// Mirrors the pipeline: extracted candidates are compiled first (with the cosmetic template fallback).
const initial = (raw: unknown) => { const compiled = compileAssemblyDescription(raw, { deferFit: true, cosmeticTemplateFallback: true }); const deferred: string[] = []; const n = normalizeCompactComponent(compiled.description, NAME, sources, { deferred }); return { n, deferred, diagnostics: compiled.diagnostics }; };
const strict = (raw: unknown) => { const n = normalizeCompactComponent(raw, NAME, sources); return n.value ? structuralReadinessErrors(raw, n.value.engineering) : n.rejected; };
const normalize = (raw: unknown) => { const n = normalizeCompactComponent(raw, NAME, sources, { deferred: [] }); if (!n.value) throw new Error(n.rejected.join('; ')); return n.value; };

describe('saved real extraction responses', () => {
  it.each([2, 3, 4])('attempt %s passes initial validation and reaches the evidence stage', n => {
    const { n: result, deferred } = initial(attempts[n]);
    expect(result.rejected).toEqual([]);
    expect(result.value!.engineering.terminals.filter(t => t.name).map(t => t.name).sort()).toEqual(['3Vo', 'CS', 'GND', 'SCK', 'SDI', 'SDO', 'VIN']);
    // Only renderable fit problems are deferred; nothing deferred can stop the renderer.
    expect(deferred.every(message => /^Component footprint extends outside PCB/.test(message))).toBe(true);
    if (n === 3) expect(deferred).toEqual([]); else expect(deferred.length).toBeGreaterThan(0);
  });
  it('turns unmapped dual-row packages lead-rows-lengthwise and draws an unbuildable cosmetic template plainly', () => {
    const { diagnostics, n } = initial(attempts[2]);
    expect(diagnostics).toEqual(expect.arrayContaining(['Operation 7: sot lead rows aligned with the longer package side', 'Operation 9: soic lead rows aligned with the longer package side', 'Operation 8: Pin pitch exceeds package length; drawn with the plain chip builder']));
    expect(buildPlanRenderErrors(n.value!.engineering as any)).toEqual([]);
  });
  it('keeps the final strict validation unchanged', () => {
    expect(strict(attempts[3])).toEqual([]);
    expect(strict(attempts[2]).join()).toMatch(/Pin pitch exceeds package length/);
    expect(strict(attempts[4]).join()).toContain('Component footprint extends outside PCB');
  });
  it('corrects attempt 4 from the two genuine drawing readings of attempt 5 before final validation', () => {
    const evidence = attempt5.pinMappingEvidence;
    expect(new Set(evidence.dimensions.map((d: any) => d.reading))).toEqual(new Set(['a', 'b']));
    const sized = applyDimensionCorrections(attempts[4], sources, evidence, inputs);
    expect(sized.applied).toEqual(['board x 25.20 -> 25.40 mm', 'board z 18.00 -> 17.78 mm']);
    expect(strict(sized.raw)).toEqual([]);
  });
});

describe('attempt 5 replay: real pin mappings and real first review', () => {
  const review1 = attempt5.reports[0];
  it('resumes from the saved history without repeating the paid review and applies the review transactionally', async () => {
    const history = legacyReviewHistory(attempt5.initialRaw, attempt5.reports, attempt5.hashes, {}, normalize);
    expect(history).toHaveLength(1);
    expect(strict(attempt5.initialRaw)).toEqual([]);
    const rejected: [number, string | undefined, string][] = [], reviewed: unknown[] = [];
    const result = await reviewLoop({ initial: attempt5.initialRaw, history, maxCorrections: 1, normalize, render: async candidate => { expect(buildPlanRenderErrors(candidate.engineering as any)).toEqual([]); return {} as any; },
      // Synthetic stand-in for the second review, which was never requested live.
      verify: async raw => { reviewed.push(raw); return { verdict: 'PASS', identity: 'MATCH', shape: 's', inventory: 'i', placement: 'p', connectors: 'c', materials: 'm', markings: 'k', uncertainty: 'synthetic', issues: [], corrections: [] } as any; },
      onRejected: (c, reason) => rejected.push([c.part, c.field, reason]) });
    expect(reviewed).toHaveLength(1);
    // The 6-lead package has no documented pitch and the drawing default does not fit its 2 mm body: rejected.
    expect(rejected).toEqual([[5, 'template', expect.stringContaining('Pin pitch exceeds package length')], [5, 'parameters', expect.any(String)]]);
    const templates = (result.raw as any).buildPlan.filter((op: any) => ['sot', 'soic'].includes(op.template)).map((op: any) => [op.part, op.template]);
    expect(templates).toEqual([[4, 'sot'], [6, 'soic']]);
    expect(strict(result.raw)).toEqual([]);
    expect(review1.corrections.length).toBeGreaterThan(10);
  });
});
