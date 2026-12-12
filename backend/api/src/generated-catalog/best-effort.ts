/**
 * Best-effort generation with graceful degradation. Deterministic and local: no provider call.
 *
 * Levels, best first:
 *  1. Verified model (all engineering and electrical gates passed): published as before.
 *  2. Partially verified model: the best candidate the production renderer built, with only the
 *     terminals whose documented mapping verifies enabled; every other terminal stays disabled.
 *  3. Simplified model: the same description with templates removed, then reduced to its
 *     board/body envelope, when the detailed geometry cannot be compiled or rendered.
 *  4. Provisional representation: a clearly labelled generic body sized from documented
 *     dimensions when available (otherwise estimated), with no terminals.
 * Missing information lowers fidelity or electrical capability; it never invents a terminal,
 * function, mapping or specification, and nothing below level 1 is labelled verified.
 */
import { validateCustomPartSpec, type CustomPartSpec, type PhysicalType } from './aipm-parts';

export type Verification = 'VISUALLY_VERIFIED' | 'ENGINEERING_VERIFIED' | 'PARTIALLY_VERIFIED' | 'PROVISIONAL';
/** Generated models that a later request reuses rather than regenerates. */
export const REUSABLE_VERIFICATIONS: Verification[] = ['VISUALLY_VERIFIED', 'ENGINEERING_VERIFIED', 'PARTIALLY_VERIFIED'];

const INCH = 25.4;
const num = (s: string) => Number(s.replace(',', '.'));
/**
 * Overall size stated in documentation ("Dimensions: 3.86 x 0.905 inches", "Size: 60 x 20 x 10 mm",
 * "25.4mm x 17.8mm"). Only a value introduced by a size word and carrying a unit is used.
 */
export function documentedSize(texts: string[]): { lengthMm: number; widthMm: number; heightMm: number | null; quote: string } | null {
  const pattern = /\b(?:dimensions?|size|board size|module size|outline)\b[^\n\d]{0,30}(\d+(?:[.,]\d+)?)\s*(mm|cm|in(?:ch(?:es)?)?|")?\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in(?:ch(?:es)?)?|")?(?:\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in(?:ch(?:es)?)?|")?)?/i;
  for (const text of texts) {
    const m = pattern.exec(text ?? '');
    if (!m) continue;
    const unit = (m[6] ?? m[4] ?? m[2] ?? '').toLowerCase();
    if (!unit) continue;
    const factor = unit === 'mm' ? 1 : unit === 'cm' ? 10 : INCH;
    const values = [m[1], m[3], m[5]].filter((v): v is string => !!v).map(v => num(v) * factor);
    if (values.some(v => !Number.isFinite(v) || v <= 0 || v > 1000)) continue;
    return { lengthMm: values[0]!, widthMm: values[1]!, heightMm: values[2] ?? null, quote: m[0].trim().slice(0, 160) };
  }
  return null;
}

const FAMILIES: [RegExp, CustomPartSpec['category'], PhysicalType][] = [
  [/\b(arduino|uno|nano|mega|esp32|esp8266|raspberry|pico|microcontroller|dev(?:elopment)? board|stm32|teensy)\b/i, 'Microcontrollers', 'pcb'],
  [/\b(wi-?fi|bluetooth|ble|lora|radio|nrf24|rf module|zigbee|gsm|gps)\b/i, 'Wireless', 'pcb'],
  [/\b(motor driver|stepper driver|driver|h-bridge|l298|drv\d+|tb\d{4})\b/i, 'Motor Drivers', 'pcb'],
  [/\b(display|oled|lcd|tft|e-?paper|led matrix|7-segment|seven segment)\b/i, 'Displays & LEDs', 'display'],
  [/\b(motor|servo|pump|fan|relay|solenoid|buzzer|speaker)\b/i, 'Actuators', 'generic'],
  [/\b(sensor|detector|probe|thermometer|hygrometer|accelerometer|gyro|imu|camera)\b/i, 'Sensors', 'sensor'],
];
/** Catalog category and generic body type from the requested name; never an electrical claim. */
export function provisionalFamily(name: string): { category: CustomPartSpec['category']; modelType: PhysicalType } {
  const found = FAMILIES.find(([pattern]) => pattern.test(name));
  return found ? { category: found[1], modelType: found[2] } : { category: 'Passive & Input', modelType: 'generic' };
}

/** A clearly labelled provisional body: documented size when available, otherwise estimated; no terminals. */
export function provisionalSpec(name: string, texts: string[]): { spec: CustomPartSpec; notes: string[] } {
  const { category, modelType } = provisionalFamily(name);
  const size = documentedSize(texts);
  const board = modelType === 'pcb' || modelType === 'sensor' || modelType === 'display';
  const width = size ? Math.max(size.lengthMm, size.widthMm) : board ? 40 : 25;
  const depth = size ? Math.min(size.lengthMm, size.widthMm) : board ? 25 : 15;
  const height = size?.heightMm ?? (board ? 8 : 12);
  const raw = { category, boardSizeMm: null, operatingVoltage: null, pins: [], physical: { modelType: modelType === 'pcb' ? 'generic' : modelType, shape: 'box', dimensionsMm: { width, depth, height }, color: board ? '#1f4f8a' : '#3a3f44', material: board ? 'pcb' : 'plastic', connectors: [], features: [] } };
  const checked = validateCustomPartSpec(raw);
  const fallback = validateCustomPartSpec({ ...raw, physical: { ...raw.physical, modelType: 'generic', material: 'plastic' } });
  const spec = (checked.spec ?? fallback.spec)!;
  const notes = [
    'Provisional representation: the exact product could not be modelled from the available evidence. This is a generic body, not the verified product.',
    size ? `Overall size from documentation (${size.quote}); height ${size.heightMm == null ? 'estimated' : 'documented'}.` : 'Overall size estimated; no documented dimensions were found.',
    'No terminals are offered: no documented and verified electrical connection is available.',
  ];
  return { spec, notes };
}

const opsOf = (raw: any) => (Array.isArray(raw?.buildPlan) ? raw.buildPlan : []) as any[];
/** Same description without parametric templates: every part drawn by its plain builder. */
export function withoutTemplates(raw: any): any {
  const d = JSON.parse(JSON.stringify(raw ?? {}));
  if (!opsOf(d).some(op => op?.template)) return null;
  for (const op of opsOf(d)) { delete op.template; delete op.parameters; }
  return d;
}
/** Only the board/body parts and their cutouts: the simplest envelope the builders can draw. */
export function envelope(raw: any): any {
  const d = JSON.parse(JSON.stringify(raw ?? {}));
  const ops = opsOf(d), keep = ops.map((op, i) => ['pcb', 'body'].includes(op?.builder) && op.parent == null ? i : -1).filter(i => i >= 0);
  if (!keep.length || keep.length === ops.length || !Array.isArray(d.parts)) return null;
  const parts = keep.map(i => d.parts[ops[i].part]);
  d.parts = parts;
  d.buildPlan = keep.map((i, index) => { const { parent: _p, anchor: _a, ...op } = ops[i]; return { ...op, part: index }; });
  // Contacts mapped to removed parts lose that mapping; explicit positions are kept.
  for (const pin of Array.isArray(d.pins) ? d.pins : []) {
    if (!Number.isInteger(pin?.part)) continue;
    const kept = keep.findIndex(i => ops[i].part === pin.part);
    if (kept >= 0) pin.part = kept; else { delete pin.part; delete pin.contactIndex; delete pin.contactRow; delete pin.contactColumn; delete pin.mappingOrientation; delete pin.mappingSource; }
  }
  delete d.visualInventory;
  return d;
}
/** Simpler valid geometry to try, in order, when the detailed description cannot be built. */
export function simplificationLadder(raw: unknown): { level: 'without-templates' | 'envelope'; raw: unknown }[] {
  const stripped = withoutTemplates(raw), outline = envelope(stripped ?? raw);
  return [...(stripped ? [{ level: 'without-templates' as const, raw: stripped }] : []), ...(outline ? [{ level: 'envelope' as const, raw: outline }] : [])];
}

type PinRow = { number: number; name: string; sourceIndex: number };
/**
 * Evidence-based simplified model, in the provider's compact description format so it passes the same
 * compile, normalization, geometry and render checks. It needs documented outer dimensions and a complete
 * numbered pin list (1..N) from a document; pins become a single row of lands along one edge. The row
 * arrangement is approximate (stated in the package note), pin names come only from the documents, and no
 * electrical kind is given, so no terminal is wireable. Without both inputs it returns null: never a bare box.
 */
export function evidenceSimplifiedDescription(name: string, texts: string[], rows: PinRow[]): any | null {
  const size = documentedSize(texts);
  if (!size) return null;
  // One pin table only: every row from the same document page, numbered 1..N without gaps or repeats.
  const page = rows[0] as (PinRow & { pageNumber?: number }) | undefined;
  if (!page || rows.some(row => row.sourceIndex !== page.sourceIndex || (row as any).pageNumber !== page.pageNumber)) return null;
  const byNumber = new Map<number, PinRow>();
  for (const row of rows) { if (!Number.isInteger(row?.number) || !row.name || byNumber.has(row.number)) return null; byNumber.set(row.number, row); }
  const count = byNumber.size;
  if (count < 2 || count > 40) return null;
  for (let n = 1; n <= count; n++) if (!byNumber.has(n)) return null;
  const length = Math.max(size.lengthMm, size.widthMm), width = Math.min(size.lengthMm, size.widthMm), thickness = 1.6, pitch = 2.54;
  if ((count - 1) * pitch > length - 2 || width < 4) return null;
  const x0 = -((count - 1) * pitch) / 2, z = width / 2 - 1.6;
  return {
    size: [length, Math.max(size.heightMm ?? thickness, thickness + 0.04), width],
    package: `Simplified model of ${name} from documented dimensions ("${size.quote}") and a documented ${count}-pin list. The pin row arrangement and board colour are approximate, not documented.`,
    parts: [
      { type: 'pcb', shape: 'box', size: [length, thickness, width], position: [0, thickness / 2, 0], color: '#2f3b35', material: 'PCB laminate (colour not documented)' },
      { type: 'header land', shape: 'ring', axis: 'Y', size: [1.85, 0.04, 1.85], innerDiameter: 1, position: [x0, thickness + 0.02, z], parentPart: 0, anchor: 'top', color: '#c5a56d', material: 'metal' },
    ],
    buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'ring', part: 1, parent: 0, anchor: 'top', count, step: [pitch, 0, 0], position: [x0, 0.02, z] }],
    pins: [...byNumber.values()].sort((a, b) => a.number - b.number).map((row, k) => ({
      id: `pin-${row.number}`, number: row.number, numberSource: row.sourceIndex, name: row.name, source: row.sourceIndex,
      position: [x0 + k * pitch, thickness, z], terminalType: 'plated through-hole', exit: '+y', part: 1,
    })),
  };
}

/**
 * Compact description around an exact ready-made model: its measured envelope and its mapped terminals.
 * The model itself is rendered from the asset; pin names come only from documented rows with the same
 * number, so every other terminal stays unnamed and disabled.
 */
export function exactAssetDescription(name: string, asset: { boundsMm: { min: number[]; max: number[] }; terminals: { number: number; positionMm: { x: number; y: number; z: number }; exit: string }[] }, rows: PinRow[]): any {
  const { min, max } = asset.boundsMm, size = [0, 1, 2].map(i => max[i]! - min[i]!), center = [0, 1, 2].map(i => (max[i]! + min[i]!) / 2);
  const named = new Map(rows.filter(row => Number.isInteger(row?.number) && row.name).map(row => [row.number, row]));
  return {
    size, package: `Exact manufacturer 3D model of ${name}; terminal functions only where documented.`,
    // The envelope plus each mapped contact as measured on the model, so even the procedural fallback is not a bare box.
    parts: [{ type: 'body', shape: 'box', size, position: center, color: '#3a3f44' },
      ...asset.terminals.map(t => ({ type: 'contact', shape: 'cylinder', axis: 'Y', size: [0.8, 0.4, 0.8], position: [t.positionMm.x, t.positionMm.y, t.positionMm.z], color: '#c5a56d', material: 'metal' }))],
    buildPlan: [{ builder: 'body', part: 0 }, ...asset.terminals.map((_, i) => ({ builder: 'cylinder', part: i + 1 }))],
    pins: asset.terminals.map(t => { const row = named.get(t.number); return { id: `pin-${t.number}`, number: t.number, ...(row ? { name: row.name, source: row.sourceIndex, numberSource: row.sourceIndex } : {}), position: [t.positionMm.x, t.positionMm.y, t.positionMm.z], exit: t.exit, terminalType: 'plated through-hole' }; }),
  };
}
