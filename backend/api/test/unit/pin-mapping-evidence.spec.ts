import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizeCompactComponent } from '../../src/generated-catalog/compact-component';
import { electricalReadinessErrors, structuralReadinessErrors, publicationIntegrityErrors } from '../../src/generated-catalog/candidate-validation';
import { applyPinMappingEvidence, mergeMappingReadings, parseMappingReading, resolvePinMapping, verifyPinMapping, type PinMappingEvidence } from '../../src/generated-catalog/pin-mapping-evidence';
import { assemblyIntegrityErrors } from '../../src/generated-catalog/assembly-integrity';
import { applyCorrections } from '../../src/generated-catalog/visual-review';

const fixture = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '../fixtures', name), 'utf8').replace(/^﻿/, ''));
const H = (c: string) => c.repeat(64);
const ID = 'Acme Module 10', REV = 'B';
const sources: any = [
  { index: 0, url: 'https://acme.test/module-10.pdf', title: 'Acme Module 10 datasheet', kind: 'pdf', tier: 'manufacturer' },
  { index: 1, url: 'https://acme.test/top.jpg', title: 'photo', kind: 'image', tier: 'manufacturer' },
  { index: 2, url: 'https://acme.test/angle.jpg', title: 'photo', kind: 'image', tier: 'manufacturer' },
  { index: 3, url: 'https://reseller.test/photo.jpg', title: 'photo', kind: 'image', tier: 'distributor' },
  { index: 4, url: 'https://reseller.test/module-10.pdf', title: 'copy', kind: 'pdf', tier: 'other' },
];
const documentaryText = {
  0: 'Module pins: VCC supply, GND ground, SDA I2C data, SCL I2C clock, VIN input, OUT output. Package pin table: 1 GND 2 TRIG 3 OUT 4 RESET 5 CTRL 6 THR 7 DIS 8 VCC',
  4: 'VCC GND SDA SCL',
};
const imageHashes = { 1: H('a'), 2: H('b'), 3: H('c') };
const inputs = { identity: ID, documentaryText, imageHashes };
const pin = (name: string, kind: string) => ({ name, kind, function: `${name} documented function`, source: 0 });
const board = (cutouts: any[] = []) => ({ type: 'pcb', size: [20, 1.6, 12], position: [0, 0.8, 0], color: 'green', cutouts });
const headerHoles = [-3.81, -1.27, 1.27, 3.81].map(x => ({ kind: 'hole', shape: 'cylinder', diameter: 1, position: [x, 0, 4] }));
/** Header family: four through-hole header contacts along +x at the front edge. */
const header = (): any => ({ revision: REV, size: [20, 10.1, 12], parts: [board(headerHoles), { type: 'maleHeader', size: [10.16, 8.5, 2.54], position: [0, 5.85, 4], rows: 1, columns: 4, pitch: 2.54 }, { type: 'chip', size: [3, 1, 3], position: [0, 2.1, -3] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'maleHeader', part: 1, parent: 0, anchor: 'top' }, { builder: 'chip', part: 2, parent: 0, anchor: 'top' }], pins: [pin('VCC', 'power'), pin('GND', 'ground'), pin('SDA', 'sda'), pin('SCL', 'scl')] });
const view = { product: ID, revision: REV, view: 'top', imageUp: '-z', order: 'left-to-right', region: [0.2, 0.6, 0.5, 0.2] };
const image = (reading: string, sourceIndex: number, labels: string[], extra: any = {}) => ({ method: 'image', reading, sourceIndex, imageSha256: (imageHashes as any)[sourceIndex] ?? H('d'), ...view, part: 1, labels, ...extra });
const evidence = (observations: any[], extra: any = {}): PinMappingEvidence => ({ version: 'labassist.pin-mapping-evidence/1', product: ID, revision: REV, observations, ...extra });
const LABELS = ['VCC', 'GND', 'SDA', 'SCL'];
const headerEvidence = () => evidence([image('a', 1, LABELS), image('b', 2, LABELS)]);

/** Structured correction, then recompilation, then independent verification. */
function compileMapped(raw: any, ev: PinMappingEvidence, name = ID, src = sources, ctx: any = inputs) {
  const mapped = applyPinMappingEvidence(raw, src, ev, ctx);
  const normalized = normalizeCompactComponent(mapped.raw, name, src);
  expect(normalized.rejected).toEqual([]);
  const model = normalized.value!.engineering;
  return { mapped, model, verification: verifyPinMapping(mapped.raw, model, ev, ctx), electrical: electricalReadinessErrors(mapped.raw, model, { ...ctx, mappingEvidence: ev }), structural: structuralReadinessErrors(mapped.raw, model), integrity: publicationIntegrityErrors(mapped.raw, model) };
}
const check = (raw: any, ev: PinMappingEvidence, ctx: any = inputs) => {
  const model = normalizeCompactComponent(raw, ID, sources).value!.engineering;
  return [...verifyPinMapping(raw, model, ev, ctx).errors, ...electricalReadinessErrors(raw, model, { ...ctx, mappingEvidence: ev })].join(' | ');
};
const placed = (labels: string[]) => { const raw = header(); raw.pins.forEach((p: any) => { const k = labels.indexOf(p.name); p.part = 1; p.contactIndex = k; p.mappingSource = 1; p.mappingOrientation = 'part-local'; p.terminalType = 'header-pin'; p.exit = '+y'; }); return raw; };

describe('evidence-backed contact mapping: component families', () => {
  it('maps a header module from two independent manufacturer photographs', () => {
    const r = compileMapped(header(), headerEvidence());
    expect(r.mapped.applied).toEqual(LABELS);
    expect(r.verification.errors).toEqual([]);
    expect(r.verification.verifiedPins.size).toBe(4);
    expect(r.electrical).toEqual([]); expect(r.structural).toEqual([]); expect(r.integrity).toEqual([]);
    const vcc = r.model.terminals.find(t => t.name === 'VCC')!;
    expect(vcc.terminalType).toBe('header-pin'); expect(vcc.exit).toBe('+y'); expect(vcc.wireable).toBe(true);
    expect(vcc.positionMm.x).toBeCloseTo(-3.81, 5);
  });

  it('maps PCB pads from a datasheet diagram and a photograph', () => {
    const holes = [-2.54, 0, 2.54].map(x => ({ kind: 'hole', shape: 'cylinder', diameter: 1, position: [x, 0, -4] }));
    const raw: any = { revision: REV, size: [20, 1.6, 12], parts: [board(holes), { type: 'chip', size: [3, 1, 3], position: [0, 2.1, 2] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'chip', part: 1, parent: 0, anchor: 'top' }], pins: [pin('VIN', 'power'), pin('GND', 'ground'), pin('OUT', 'analog')] };
    const labels = ['VIN', 'GND', 'OUT'];
    const ev = evidence([{ method: 'diagram', reading: 'a', sourceIndex: 0, pageNumber: 2, ...view, part: 0, holes: [0, 1, 2], labels }, image('b', 1, labels, { part: 0, holes: [0, 1, 2] })]);
    const r = compileMapped(raw, ev);
    expect(r.verification.errors).toEqual([]); expect(r.electrical).toEqual([]); expect(r.integrity).toEqual([]);
    const out = r.model.terminals.find(t => t.name === 'OUT')!;
    expect(out.terminalType).toBe('pad'); expect([out.positionMm.x, out.positionMm.y, out.positionMm.z]).toEqual([2.54, 1.6, -4]);
  });

  it('maps a DIP package from a quoted pin table and a numbered pinout diagram', () => {
    const names = ['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THR', 'DIS', 'VCC'];
    const raw: any = { revision: REV, size: [20, 4.9, 12], parts: [board(), { type: 'chip', size: [6.4, 3.3, 9.6], position: [0, 3.25, 0] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'chip', part: 1, parent: 0, anchor: 'top', template: 'dip', parameters: { pinCount: 8, pitchMm: 2.54 } }], pins: names.map(n => pin(n, n === 'GND' ? 'ground' : n === 'VCC' ? 'power' : 'digital')) };
    const figure = { method: 'diagram', reading: 'a', sourceIndex: 0, pageNumber: 3, ...view, part: 1 };
    const table = { method: 'table', reading: 'b', sourceIndex: 0, pageNumber: 2, product: ID, revision: REV, quote: '1 GND 2 TRIG 3 OUT 4 RESET 5 CTRL 6 THR 7 DIS 8 VCC', rows: names.map((name, i) => ({ number: i + 1, name })) };
    const rows = (numbers: number[]) => [
      { ...figure, order: 'top-to-bottom', contacts: [0, 1, 2, 3], labels: names.slice(0, 4), numbers: numbers.slice(0, 4) },
      { ...figure, order: 'bottom-to-top', contacts: [4, 5, 6, 7], labels: names.slice(4), numbers: numbers.slice(4) },
    ];
    const r = compileMapped(raw, evidence([...rows([1, 2, 3, 4, 5, 6, 7, 8]), table]));
    expect(r.verification.errors).toEqual([]);
    expect(r.verification.associations.map(a => [a.name, a.contactIndex, a.number])).toEqual(expect.arrayContaining([['GND', 0, 1], ['CTRL', 7, 5], ['VCC', 4, 8]]));
    expect(r.electrical).toEqual([]);
    expect(r.model.terminals.find(t => t.name === 'VCC')!.terminalType).toBe('dip-lead');
    // A figure numbering that contradicts the quoted table is rejected, not reconciled.
    expect(resolvePinMapping(raw, sources, evidence([...rows([2, 1, 3, 4, 5, 6, 7, 8]), table]), inputs).errors.join(' ')).toContain('Conflicting evidence: table pin 2 is trig, figure shows gnd');
    // A table row whose number is not next to its name in the quote is rejected.
    expect(resolvePinMapping(raw, sources, evidence([...rows([1, 2, 3, 4, 5, 6, 7, 8]), { ...table, rows: [{ number: 1, name: 'TRIG' }] }]), inputs).errors.join(' ')).toContain('row 1 TRIG is not in the quoted text');
  });

  it('maps a JST connector from two photographs', () => {
    const raw: any = { revision: REV, size: [20, 7.6, 12], parts: [board(), { type: 'box', size: [12, 6, 6], position: [0, 4.6, 0] }], buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'box', part: 1, parent: 0, anchor: 'top', template: 'jst', parameters: { pinCount: 4, pitchMm: 2 } }], pins: [pin('GND', 'ground'), pin('VCC', 'power'), pin('SDA', 'sda'), pin('SCL', 'scl')] };
    const labels = ['GND', 'VCC', 'SDA', 'SCL'];
    const r = compileMapped(raw, evidence([image('a', 1, labels), image('b', 2, labels)]));
    expect(r.verification.errors).toEqual([]); expect(r.electrical).toEqual([]);
    const scl = r.model.terminals.find(t => t.name === 'SCL')!;
    expect(scl.terminalType).toBe('connector-contact'); expect(scl.exit).toBe('-z'); expect(scl.positionMm.x).toBeCloseTo(3, 5);
  });
});

describe('evidence-backed contact mapping: negative cases', () => {
  const ok = placed(LABELS);
  it('accepts the correctly placed candidate', () => expect(check(ok, headerEvidence())).toBe(''));
  it('rejects wrong identity and wrong revision', () => {
    expect(check(ok, headerEvidence(), { ...inputs, identity: 'Acme Module 11' })).toContain('identity mismatch');
    expect(check({ ...ok, revision: 'C' }, headerEvidence())).toContain('revision mismatch');
    // An observation of another revision is excluded, so the remaining reading is uncorroborated.
    const other = evidence(headerEvidence().observations.map((o: any, i) => i ? { ...o, revision: 'A' } : o));
    expect(resolvePinMapping(ok, sources, other, inputs).diagnostics).toContain('Mapping observation 2: excluded, other revision (A)');
    expect(check(ok, other)).toContain('Uncorroborated mapping for VCC');
  });
  it('rejects altered image bytes, non-manufacturer and wrong-kind sources', () => {
    expect(check(ok, headerEvidence(), { ...inputs, imageHashes: { ...imageHashes, 2: H('e') } })).toContain('image bytes do not match');
    expect(check(ok, evidence([image('a', 1, LABELS), image('b', 3, LABELS)]))).toContain('not a manufacturer source');
    expect(check(ok, evidence([image('a', 1, LABELS), { ...image('b', 0, LABELS), method: 'image' }]))).toContain('wrong source kind');
  });
  it('rejects uncorroborated readings: one reading, or one image read twice', () => {
    expect(check(ok, evidence([image('a', 1, LABELS)]))).toContain('Uncorroborated mapping for VCC');
    expect(check(ok, evidence([image('a', 1, LABELS), image('b', 1, LABELS)]))).toContain('Uncorroborated');
    expect(check(ok, evidence([image('a', 1, LABELS), image('a', 2, LABELS)]))).toContain('Uncorroborated');
  });
  it('detects swapped pins and conflicting evidence', () => {
    const swapped = placed(['GND', 'VCC', 'SDA', 'SCL']);
    expect(check(swapped, headerEvidence())).toMatch(/Swapped pin: VCC is at the contact evidenced for GND.*Unverified physical mapping: VCC/);
    const conflict = check(ok, evidence([image('a', 1, LABELS), image('b', 2, ['GND', 'VCC', 'SDA', 'SCL'])]));
    expect(conflict).toContain('Conflicting evidence at contact 1:0: gnd vs vcc');
  });
  it('detects reversed orientation', () => expect(check(placed([...LABELS].reverse()), headerEvidence())).toContain('Incorrect orientation: contact order of part 1 is reversed'));
  it('detects missing, extra, duplicate and undocumented pins', () => {
    expect(check(ok, evidence([image('a', 1, LABELS.slice(0, 3)), image('b', 2, LABELS.slice(0, 3))]))).toContain('3 labels for 4 contacts');
    const missing = placed(LABELS); missing.pins.pop();
    expect(check(missing, headerEvidence())).toContain('Missing pin: SCL is evidenced but not described');
    const duplicate = placed(LABELS); duplicate.pins[3].name = 'SDA';
    expect(check(duplicate, headerEvidence())).toContain('Duplicate pin: sda');
    expect(check(ok, evidence([image('a', 1, ['VCC', 'GND', 'GND', 'SCL']), image('b', 2, LABELS)]))).toContain('duplicate pin label');
    expect(check(ok, evidence([image('a', 1, ['VCC', 'GND', 'SDA', 'XCLK']), image('b', 2, LABELS)]))).toContain('XCLK'.toLowerCase());
  });
  it('rejects ambiguous orientation, invalid regions and unquoted tables', () => {
    expect(check(ok, evidence([image('a', 1, LABELS, { order: 'top-to-bottom' }), image('b', 2, LABELS)]))).toContain('reading order is ambiguous');
    expect(check(ok, evidence([image('a', 1, LABELS, { region: [0.8, 0.5, 0.4, 0.2] }), image('b', 2, LABELS)]))).toContain('cited region is outside');
    expect(check(ok, evidence([image('a', 1, LABELS), { method: 'table', reading: 'b', sourceIndex: 0, product: ID, revision: REV, quote: '1 VCC 2 GND 3 SDA 4 SCL', rows: [{ number: 1, name: 'VCC' }] }]))).toContain('quoted table text does not occur');
  });
  it('rejects invalid provider readings structurally', () => {
    expect(parseMappingReading({ product: ID, revision: REV, observations: [{ method: 'image', sourceIndex: 1, product: ID, revision: REV, view: 'top', imageUp: '-z', order: 'left-to-right', part: 1, region: [0, 0, 1, 1], labels: ['VCC'] }] }, 'a')).toBeNull();
    expect(parseMappingReading({ product: ID, revision: REV, observations: [{ method: 'code', sourceIndex: 0, product: ID, revision: REV }] }, 'a')).toBeNull();
  });
});

describe('integrity, determinism and structured correction', () => {
  it('detects blocked holes, misaligned contacts and intersections', () => {
    const blocked = header(); blocked.parts[2].position = [-1.27, 2.1, 3.5];
    expect(assemblyIntegrityErrors(blocked).join(' ')).toMatch(/Operation 2: chip blocks PCB hole 1.*Operations 1 and 2 intersect/);
    const misaligned = header(); misaligned.parts[1].position = [1, 5.85, 4];
    expect(assemblyIntegrityErrors(misaligned).join(' ')).toContain('Operation 1: contacts are not aligned with PCB hole');
    expect(assemblyIntegrityErrors(header())).toEqual([]);
  });
  it('is deterministic and independent of reading arrival order', () => {
    const a = parseMappingReading({ product: ID, revision: REV, observations: [image('x', 1, LABELS)] }, 'a')!, b = parseMappingReading({ product: ID, revision: REV, observations: [image('x', 2, LABELS)] }, 'b')!;
    const one = mergeMappingReadings(ID, [a, b])!, two = mergeMappingReadings(ID, [b, a])!;
    expect(two).toEqual(one);
    expect(JSON.stringify(compileMapped(header(), two).model)).toBe(JSON.stringify(compileMapped(header(), one).model));
  });
  it('corrects swapped pins through structured data and recompilation', () => {
    const swapped = placed(['GND', 'VCC', 'SDA', 'SCL']);
    expect(check(swapped, headerEvidence())).toContain('Swapped pin');
    const r = compileMapped(swapped, headerEvidence());
    expect(r.verification.errors).toEqual([]); expect(r.electrical).toEqual([]);
  });
  it('never lets a visual correction rewrite an evidenced contact association', () => {
    expect(() => applyCorrections(placed(LABELS), [{ action: 'set-pin', part: 0, field: 'contactIndex', valueJson: '3', evidence: 'REFERENCE 1' }])).toThrow('Unsupported terminal correction');
  });
});

describe('saved BME280 evidence (mocked readings, no provider)', () => {
  const saved = fixture('bme280-saved-mapping-evidence.json');
  const raw = { ...fixture('live-bme280-extraction.json'), revision: 'STEMMA QT' };
  const ctx = { identity: saved.name, documentaryText: saved.documentaryText, imageHashes: saved.imageHashes };
  const readings = saved.mockedReadings.map((r: any, i: number) => parseMappingReading(r, ['a', 'b'][i]!)!);
  const ev = mergeMappingReadings(saved.name, readings)!;
  it('corroborates the silkscreen order from two manufacturer photographs', () => {
    expect(readings.every(Boolean)).toBe(true);
    const resolution = resolvePinMapping(raw, saved.sources, ev, ctx);
    expect(resolution.errors).toEqual([]);
    expect([...resolution.associations].sort((a, b) => a.contactIndex - b.contactIndex).map(a => a.name)).toEqual(['VIN', '3Vo', 'GND', 'SCK', 'SDO', 'SDI', 'CS']);
  });
  it('applies the mapping to the saved extraction and reports the remaining real blockers', () => {
    const r = compileMapped(raw, ev, saved.name, saved.sources, ctx);
    expect(r.mapped.applied).toHaveLength(7);
    expect(r.verification.errors).toEqual([]); expect(r.verification.verifiedPins.size).toBe(7);
    expect(r.electrical.join(' ')).not.toContain('Unverified physical mapping');
    // The saved extraction reports undocumented signal kinds (input/io) for four pins.
    expect(r.electrical.join(' ')).toContain('Documented terminal set is incomplete: 3 of 7');
    // Its header overlaps the two front mounting holes of the described board.
    expect(r.integrity).toEqual(['Operation 2: contacts are not aligned with PCB hole 2', 'Operation 2: contacts are not aligned with PCB hole 3']);
  });
  it('rejects the saved evidence for another revision, a distributor photograph or a missing reading', () => {
    expect(resolvePinMapping({ ...raw, revision: 'original' }, saved.sources, ev, ctx).errors).toEqual(['Mapping evidence revision mismatch']);
    const distributor = saved.sources.find((s: any) => s.kind === 'image' && s.tier === 'distributor').index;
    const swappedSource = mergeMappingReadings(saved.name, [readings[0], { ...readings[1], observations: readings[1].observations.map((o: any) => ({ ...o, sourceIndex: distributor, imageSha256: saved.imageHashes[distributor] })) }])!;
    expect(resolvePinMapping(raw, saved.sources, swappedSource, ctx).errors.join(' ')).toContain('not a manufacturer source');
    expect(resolvePinMapping(raw, saved.sources, mergeMappingReadings(saved.name, [readings[0]])!, ctx).errors.join(' ')).toContain('Uncorroborated mapping for VIN');
  });
});
