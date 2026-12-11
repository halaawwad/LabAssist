/**
 * Real provider output (Adafruit INA219 904, saved before normalization) replayed offline:
 * the generic repair removes a redundant operation and terminals on a repeated header land are
 * accepted only when each sits exactly on one copy. No provider is called.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compileAssemblyDescription } from '../../src/generated-catalog/assembly-compiler';
import { normalizeCompactComponent, parseCompactResponse } from '../../src/generated-catalog/compact-component';

const text = readFileSync(resolve(__dirname, '../fixtures/ina219-extraction.json'), 'utf8');
const sources = Array.from({ length: 12 }, (_, index) => ({ index, kind: 'pdf', url: `https://example.org/s${index}.pdf`, title: `Source ${index}`, tier: 'manufacturer' })) as any;
const normalize = (raw: any) => {
  const compiled = compileAssemblyDescription(raw, { deferFit: true, cosmeticTemplateFallback: true });
  if (compiled.errors.length) return { errors: compiled.errors };
  const n = normalizeCompactComponent(compiled.description, 'Adafruit INA219 904', sources, { deferred: [] });
  return n.value ? { value: n.value } : { errors: n.rejected };
};

describe('saved extraction replay (INA219)', () => {
  it('normalizes after the generic repair, keeping every documented terminal', () => {
    const raw: any = parseCompactResponse(text);
    expect(raw.buildPlanRepairs).toEqual(['removed redundant operation 1 for part 14']);
    const result = normalize(raw);
    expect(result.errors).toBeUndefined();
    expect(result.value!.engineering.terminals.filter((t: any) => t.name).length).toBe(12);
  });
  it('rejects a terminal on a repeated land that matches no single copy (ambiguous identity)', () => {
    const raw: any = parseCompactResponse(text);
    // The screw-terminal contact lies on its repeated land (linked by position) but 0.6 mm off the copy centre.
    const pin = raw.pins.find((p: any) => p.id === 'J1-VIN-');
    pin.position = [pin.position[0] + 0.6, pin.position[1], pin.position[2]];
    expect(normalize(raw).errors?.join(' ')).toMatch(/explicit terminal identities/);
  });
  it('rejects conflicting duplicate operations instead of choosing one', () => {
    const raw: any = JSON.parse(text);
    raw.buildPlan[2] = { ...raw.buildPlan[2], position: [10.2, 0.02, 7.65], step: [-20.4, 0, 0] };
    raw.buildPlan[1] = { ...raw.buildPlan[1], position: [-10.2, 0.02, 7.65] };
    const parsed: any = parseCompactResponse(JSON.stringify(raw));
    expect(parsed.buildPlanRepairs).toBeUndefined();
    expect(normalize(parsed).errors?.join(' ')).toMatch(/Invalid builder or part in operation 2/);
  });
});
