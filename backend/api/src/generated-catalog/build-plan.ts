/** Validated procedural operations. Coordinates are millimetres and XYZ degrees. */
export const BUILDERS = ['pcb','box','cylinder','body','chip','maleHeader','femaleHeader','terminal','smd','lead','ring','cone'] as const;
export type Builder = typeof BUILDERS[number];
export const ANCHORS = ['top','bottom','center','frontEdge','backEdge','leftEdge','rightEdge'] as const;
export type Anchor = typeof ANCHORS[number];
export const TEMPLATES = ['dip','soic','sot','qfp','qfn','lga','sensor-can','round-can','smd-resistor','smd-capacitor','smd-diode','smd-led','electrolytic','jst','usb','button','switch'] as const;
/** Compact provider guidance for templates implemented by the local renderer. */
export const TEMPLATE_GUIDANCE = `Detailed templates (set template on a feature operation): dip, soic, sot, qfp, qfn, lga: IC body and contacts; parameters.pinCount is required, pitchMm is in mm (default 1.27). dip and soic require even pin counts; qfp, qfn and lga require multiples of four. Leads are cosmetic and do not establish electrical functions. sensor-can: rectangular metal package with aperture, optional openingMm; round-can: cylindrical metal can (ultrasonic transducer, buzzer, crystal can) with an optional top opening openingMm; for any round body use round-can or the cylinder builder, never box. smd-resistor, smd-capacitor, smd-diode, smd-led: surface mounted bodies with contacts. electrolytic: cylindrical capacitor sleeve, metal cap and leads; jst and usb: open connector housing with contacts, optional pinCount; button and switch: housing and actuator. Set size and material on the part. Template geometry is centred on the part; connector openings face local -Z. Use only when supported by evidence, prefer these templates for recognizable packages, and do not invent electrical functions. Parent-relative anchor offsets are in millimetres; rotation is local XYZ degrees. Repetition uses count and step on the operation.`;
export type Template = typeof TEMPLATES[number];
export interface BuildOperation {
  builder: Builder;
  partId: string;
  parent?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  count?: number;
  step?: [number, number, number];
  /** position is the local millimetre offset from the parent's anchor. */
  anchor?: Anchor;
  template?: Template;
  parameters?: { pinCount?: number; pitchMm?: number; rows?: number; columns?: number; openingMm?: number };
}
const vector = (v: unknown): v is [number,number,number] => Array.isArray(v) && v.length === 3 && v.every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 1000);
export function validateBuildPlan(raw: unknown, ids: string[]): { plan?: BuildOperation[]; error?: string } {
  if (!Array.isArray(raw) || !raw.length || raw.length > 80) return {error:'buildPlan must contain 1–80 operations'};
  const used = new Set<number>();
  const plan: BuildOperation[] = [];
  for (let i=0;i<raw.length;i++) {
    const o = raw[i];
    if (!o || typeof o !== 'object' || !BUILDERS.includes(o.builder) || !Number.isInteger(o.part) || o.part < 0 || o.part >= ids.length || used.has(o.part)) return {error:`Invalid builder or part in operation ${i}`};
    if (o.parent != null && (!Number.isInteger(o.parent) || o.parent < 0 || o.parent >= i)) return {error:`Invalid parent in operation ${i}`};
    if (o.parent != null && (plan[o.parent]?.count ?? 1) > 1) return {error:`Repeated operation cannot be a parent in operation ${i}`};
    if (o.anchor != null && (!ANCHORS.includes(o.anchor) || o.parent == null)) return {error:`Invalid anchor in operation ${i}`};
    if (o.template != null && !TEMPLATES.includes(o.template)) return {error:`Invalid template in operation ${i}`};
    if (o.parameters != null) {
      if (!o.template || typeof o.parameters !== 'object' || Array.isArray(o.parameters)) return {error:`Invalid template parameters in operation ${i}`};
      const ranges:Record<string,[number,number]> = {pinCount:[1,128],pitchMm:[0.1,20],rows:[1,16],columns:[1,64],openingMm:[0.05,20]};
      for (const [key,value] of Object.entries(o.parameters)) {
        const range=ranges[key];
        if (!range || typeof value !== 'number' || !Number.isFinite(value) || value<range[0] || value>range[1] || (['pinCount','rows','columns'].includes(key) && !Number.isInteger(value))) return {error:`Invalid template parameter ${key} in operation ${i}`};
      }
    }
    if ((o.position != null && !vector(o.position)) || (o.rotation != null && !vector(o.rotation)) || (o.step != null && !vector(o.step))) return {error:`Invalid vector in operation ${i}`};
    if (o.count != null && (!Number.isInteger(o.count) || o.count < 1 || o.count > 32 || (o.count > 1 && !vector(o.step)))) return {error:`Invalid repetition in operation ${i}`};
    used.add(o.part);
    plan.push({builder:o.builder,partId:ids[o.part]!, ...(o.parent != null ? {parent:o.parent} : {}), ...(o.position != null ? {position:o.position} : {}), ...(o.rotation != null ? {rotation:o.rotation} : {}), ...(o.count != null ? {count:o.count} : {}), ...(o.step != null ? {step:o.step} : {}), ...(o.anchor != null ? {anchor:o.anchor} : {}), ...(o.template != null ? {template:o.template} : {}), ...(o.parameters != null ? {parameters:o.parameters} : {})});
  }
  if (used.size !== ids.length) return {error:'Every described part must occur exactly once in buildPlan'};
  return {plan};
}

/**
 * Deterministic, generic repair of a provider build plan before validation. It removes only
 * unambiguous redundancy and never adds or chooses geometry, terminals or electrical data:
 *  - an operation whose every stated field is repeated, with the same value, by another operation
 *    for the same part (a subset) is removed in favour of that more complete operation;
 *  - a parent that pointed at a removed operation follows the operation that replaced it.
 * Operations that disagree on any field (conflicting geometry) and invalid operations are left
 * unchanged, so validation rejects them.
 */
export function repairBuildPlan(raw: unknown): { raw: unknown; repairs: string[] } {
  const d = raw as { parts?: unknown[]; buildPlan?: unknown[] } | null;
  if (!d || typeof d !== 'object' || !Array.isArray(d.parts) || !Array.isArray(d.buildPlan)) return { raw, repairs: [] };
  const n = d.parts.length, ops = d.buildPlan as any[];
  const valid = (o: any) => !!o && typeof o === 'object' && BUILDERS.includes(o.builder) && Number.isInteger(o.part) && o.part >= 0 && o.part < n;
  const stated = (o: any) => Object.entries(o).filter(([, v]) => v !== null && v !== undefined);
  // a is contained in b: every field a states has the same value in b.
  const within = (a: any, b: any) => stated(a).every(([k, v]) => JSON.stringify(b[k]) === JSON.stringify(v));
  const replacedBy = new Map<number, number>();
  ops.forEach((o, i) => {
    if (!valid(o)) return;
    const others = ops.map((b, j) => ({ b, j })).filter(({ b, j }) => j !== i && valid(b) && b.part === o.part);
    if (!others.length || !others.every(({ b }) => within(o, b) || within(b, o))) return; // any conflict: unchanged
    // The most complete operation of the group survives (the first one when equally complete).
    const group = [{ b: o, j: i }, ...others].sort((x, y) => stated(y.b).length - stated(x.b).length || x.j - y.j);
    if (group[0]!.j !== i && group.every(({ b }) => within(b, group[0]!.b))) replacedBy.set(i, group[0]!.j);
  });
  if (!replacedBy.size) return { raw, repairs: [] };
  const repairs = [...replacedBy].map(([i]) => `removed redundant operation ${i} for part ${ops[i].part}`);
  const kept = ops.map((_, i) => i).filter(i => !replacedBy.has(i));
  const index = new Map(kept.map((old, i) => [old, i]));
  const plan = kept.map((old, i) => {
    const o = { ...ops[old] };
    if (Number.isInteger(o.parent) && (replacedBy.has(o.parent) || index.has(o.parent))) {
      const mapped = index.get(replacedBy.get(o.parent) ?? o.parent)!;
      if (mapped < i) { if (mapped !== o.parent) repairs.push(`operation ${old} parent ${o.parent} -> ${mapped}`); o.parent = mapped; }
    }
    return o;
  });
  return { raw: { ...d, buildPlan: plan }, repairs };
}
