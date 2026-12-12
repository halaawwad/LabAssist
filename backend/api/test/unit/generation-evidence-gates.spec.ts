import { classifyPdfPage } from '../../src/generated-catalog/pdf-evidence';
import { documentedOperatingVoltage, manufacturerSource, resolveDimensions, type PinMappingEvidence } from '../../src/generated-catalog/pin-mapping-evidence';
import { applyCorrections } from '../../src/generated-catalog/visual-review';

const ID = 'Acme Board 7', REV = 'unmarked';
const sources: any = [
  { index: 0, url: 'https://mirror.test/acme-board-7.pdf', title: 'guide', kind: 'pdf', tier: 'other' },
  { index: 1, url: 'https://learn.acme.test/board-7', title: 'product', kind: 'html', tier: 'manufacturer' },
  { index: 2, url: 'https://other.test/copy.pdf', title: 'copy', kind: 'pdf', tier: 'other' },
];
const text = { 0: 'Pinouts: VIN takes 3-5VDC. SPI Logic pins: SCK - SPI clock. © Acme https://learn.acme.test/board-7 Page 6', 1: 'Board 7', 2: 'Copied guide without origin' };
const raw: any = { revision: REV, parts: [{ type: 'pcb', size: [17.78, 1.6, 19.05], position: [0, 0.8, 0], color: 'blue', cutouts: [{ kind: 'hole', shape: 'cylinder', diameter: 2.5, position: [-6.35, 0, -7] }, { kind: 'hole', shape: 'cylinder', diameter: 2.5, position: [6.35, 0, -7] }] }], buildPlan: [{ builder: 'pcb', part: 0 }],
  pins: [{ id: 'sck', name: 'SCK', function: 'clock', kind: 'input', source: 0 }] };
const dim = (reading: string, extra: any = {}) => ({ reading, sourceIndex: 0, pageNumber: 24, region: [0.4, 0.1, 0.2, 0.05], product: ID, revision: REV, part: 0, quantity: 'size', axis: 'x', value: 0.7, unit: 'in', ...extra });
const ev = (dimensions: any[]): PinMappingEvidence => ({ version: 'labassist.pin-mapping-evidence/1', product: ID, revision: REV, observations: [], dimensions });
const inputs = { identity: ID, documentaryText: text, renderedPages: [{ sourceIndex: 0, page: 24 }, { sourceIndex: 2, page: 24 }] };

it('classifies dimensioned drawing pages, not contents pages', () => {
  expect(classifyPdfPage('Schematic Click to enlarge Dimensions In inches')?.purpose).toBe('mechanical');
  expect(classifyPdfPage('Guide Contents Overview Pinouts Dimensions In inches')).toBeNull();
});
it('grants manufacturer provenance only to mirrors that cite the manufacturer host', () => {
  expect(manufacturerSource(sources, 0, text)).toBe(true);
  expect(manufacturerSource(sources, 2, text)).toBe(false);
});
it('verifies corroborated drawing dimensions against the candidate', () => {
  const ok = resolveDimensions(raw, sources, ev([dim('a'), dim('b', { value: 17.78, unit: 'mm' }), dim('a', { quantity: 'hole-distance', holes: [0, 1], value: 0.5 }), dim('b', { quantity: 'hole-distance', holes: [1, 0], value: 0.5 })]), inputs);
  expect(ok.errors).toEqual([]); expect(ok.verified.map(v => [v.quantity, Number(v.valueMm.toFixed(2))])).toEqual([['hole-distance', 12.7], ['size', 17.78]]);
  expect(resolveDimensions(raw, sources, ev([dim('a')]), inputs).errors.join()).toContain('Uncorroborated dimension');
  expect(resolveDimensions(raw, sources, ev([dim('a'), dim('b', { value: 0.75 })]), inputs).errors.join()).toContain('Conflicting dimension readings');
  expect(resolveDimensions(raw, sources, ev([dim('a', { value: 0.75 }), dim('b', { value: 0.75 })]), inputs).errors.join()).toContain('Dimension mismatch');
  expect(resolveDimensions(raw, sources, ev([dim('a', { pageNumber: 23 }), dim('b', { pageNumber: 23 })]), inputs).errors.join()).toContain('not rendered');
  expect(resolveDimensions(raw, sources, ev([dim('a', { sourceIndex: 2 }), dim('b', { sourceIndex: 2 })]), inputs).errors.join()).toContain('not a manufacturer drawing');
  const otherRevision = resolveDimensions(raw, sources, ev([dim('a'), dim('b', { revision: 'STEMMA QT' })]), inputs);
  expect(otherRevision.diagnostics.join()).toContain('excluded'); expect(otherRevision.errors.join()).toContain('Uncorroborated');
});
it('accepts a supply range only from a verbatim quote stating both limits', () => {
  expect(documentedOperatingVoltage({ operatingVoltage: { min: 3, max: 5, source: 0, quote: 'takes 3-5VDC' } }, sources, text)).toMatchObject({ min: 3, max: 5, evidence: { status: 'DOCUMENTED', sourceIndex: 0 } });
  expect(documentedOperatingVoltage({ operatingVoltage: { min: 3, max: 12, source: 0, quote: 'takes 3-5VDC' } }, sources, text)).toBeNull();
  expect(documentedOperatingVoltage({ operatingVoltage: { min: 3, max: 5, source: 0, quote: 'takes 3-5 volts always' } }, sources, text)).toBeNull();
});
it('corrects a pin kind only from a quote naming the pin and stating the kind', () => {
  const candidate = { ...raw, buildPlan: [{ builder: 'pcb', part: 0 }] };
  const fix = (quote: string, valueJson = '"spi"') => applyCorrections(candidate, [{ action: 'set-pin-evidence', part: 0, terminalId: 'sck', field: 'kind', valueJson, documentSource: 0, quote, evidence: 'REFERENCE 1' }], text);
  expect(fix('SPI Logic pins: SCK - SPI clock').pins[0].kind).toBe('spi');
  expect(() => fix('SPI Logic pins: SCK - SPI clock', '"pwm"')).toThrow('not supported');
  expect(() => fix('VIN takes 3-5VDC')).toThrow('not supported');
});
import { applyDimensionCorrections } from '../../src/generated-catalog/pin-mapping-evidence';
import { compileAssemblyDescription } from '../../src/generated-catalog/assembly-compiler';
it('normalises drilled-hole synonyms on boards to through holes', () => {
  const d = compileAssemblyDescription({ parts: [{ type: 'pcb', size: [20, 1.6, 12], position: [0, 0.8, 0], cutouts: [{ kind: 'plated-through', shape: 'cylinder', diameter: 1, position: [0, 0, 0] }] }], buildPlan: [{ builder: 'pcb', part: 0 }] }).description;
  expect(d.parts[0].cutouts[0]).toMatchObject({ kind: 'hole', depth: 1.6 });
});
it('corrects a slightly wrong board size only from corroborated drawing readings', () => {
  const near = { ...raw, parts: [{ ...raw.parts[0], size: [17.6, 1.6, 19.05] }] };
  expect(applyDimensionCorrections(near, sources, ev([dim('a'), dim('b')]), inputs).applied).toEqual(['board x 17.60 -> 17.78 mm']);
  expect(applyDimensionCorrections(near, sources, ev([dim('a')]), inputs).applied).toEqual([]);
  expect(applyDimensionCorrections({ ...raw, parts: [{ ...raw.parts[0], size: [15, 1.6, 19.05] }] }, sources, ev([dim('a'), dim('b')]), inputs).applied).toEqual([]);
});
import { namesIdentity } from '../../src/generated-catalog/pin-mapping-evidence';
it('accepts a printed identifier only when all of its tokens belong to the identity', () => {
  expect(namesIdentity('BME280', 'Adafruit BME280 2652')).toBe(true);
  expect(namesIdentity('Adafruit BME280 2652', 'Adafruit BME280 2652')).toBe(true);
  expect(namesIdentity('BMP280', 'Adafruit BME280 2652')).toBe(false);
  expect(namesIdentity('BME280 STEMMA', 'Adafruit BME280 2652')).toBe(false);
  expect(namesIdentity('Adafruit', 'Adafruit BME280 2652')).toBe(false);
  expect(namesIdentity('', 'Adafruit BME280 2652')).toBe(false);
});
