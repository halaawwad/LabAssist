/**
 * Deterministic physical integrity of a compiled PCB assembly, in the description
 * frame (mm, Y up). Detects through holes covered by mounted parts, contact groups
 * that sit over holes without aligning with them, and intersecting sibling parts.
 * Checks are generic; nothing here is specific to a product.
 */
import { compileAssemblyDescription } from './assembly-compiler';
import { applyMatrix, multiplyMatrix, rotationXYZ, transposeMatrix, type Vector3Tuple } from './assembly-transforms';
import { contactGroup } from './pin-mapping-evidence';

const vec3 = (v: unknown): v is Vector3Tuple => Array.isArray(v) && v.length === 3 && v.every(x => typeof x === 'number' && Number.isFinite(x));
const CONTACT_BUILDERS = ['maleHeader', 'femaleHeader', 'terminal'];
const CONTACT_TEMPLATES = ['jst', 'usb', 'dip'];
const EPS = 0.05;

export function assemblyIntegrityErrors(rawInput: unknown): string[] {
  const d = compileAssemblyDescription(rawInput).description as any;
  if (!d || !Array.isArray(d.parts) || !Array.isArray(d.buildPlan)) return [];
  const errors: string[] = [];
  const ancestors = (index: number) => { const out = new Set<number>(); let current = d.buildPlan[index]?.parent, guard = 0; while (current != null && guard++ < 100) { out.add(current); current = d.buildPlan[current]?.parent; } return out; };
  d.buildPlan.forEach((boardOp: any, boardIndex: number) => {
    const board = d.parts[boardOp?.part];
    if (boardOp?.builder !== 'pcb' || !board || !vec3(board.size) || !vec3(board.position)) return;
    const rb = rotationXYZ(vec3(board.rotation) ? board.rotation : [0, 0, 0]), inverse = transposeMatrix(rb);
    const toBoard = (p: Vector3Tuple) => applyMatrix(inverse, [p[0] - board.position[0], p[1] - board.position[1], p[2] - board.position[2]]);
    const holes = (Array.isArray(board.cutouts) ? board.cutouts : []).map((c: any, index: number) => ({ c, index })).filter(({ c }: any) => c && ['hole', 'opening'].includes(c.kind) && (c.shape ?? 'cylinder') === 'cylinder' && vec3(c.position) && (typeof c.diameter === 'number' || vec3(c.size)))
      .map(({ c, index }: any) => ({ index, x: c.position[0], z: c.position[2], r: (typeof c.diameter === 'number' ? c.diameter : Math.min(c.size[0], c.size[2])) / 2 }));
    const mounted = d.buildPlan.map((op: any, index: number) => ({ op, index })).filter(({ op, index }: any) => index !== boardIndex && op?.builder !== 'lead' && ancestors(index).has(boardIndex)).flatMap(({ op, index }: any) => {
      const part = d.parts[op.part];
      if (!part || !vec3(part.size) || !vec3(part.position)) return [];
      const relative = multiplyMatrix(inverse, rotationXYZ(vec3(part.rotation) ? part.rotation : [0, 0, 0])), half = part.size.map((v: number) => v / 2);
      const extent = relative.map(row => row.reduce((sum, v, j) => sum + Math.abs(v) * half[j]!, 0)) as Vector3Tuple;
      return [{ op, index, part, centre: toBoard(part.position), extent }];
    });
    const surface = board.size[1] / 2;
    for (const m of mounted) {
      const touches = m.centre[1] - m.extent[1] <= surface + EPS && m.centre[1] + m.extent[1] >= -surface - EPS;
      if (!touches) continue;
      const contacts = CONTACT_BUILDERS.includes(m.op.builder) || CONTACT_TEMPLATES.includes(m.op.template);
      const group = contacts ? contactGroup(d, m.op.part) : null;
      const positions = group && typeof group !== 'string' ? group.positions.map(toBoard) : [];
      for (const hole of holes) {
        const dx = Math.max(Math.abs(hole.x - m.centre[0]) - m.extent[0], 0), dz = Math.max(Math.abs(hole.z - m.centre[2]) - m.extent[2], 0);
        if (dx * dx + dz * dz >= Math.max(hole.r - EPS, 0) ** 2) continue;
        const aligned = positions.some(p => Math.hypot(p[0] - hole.x, p[2] - hole.z) <= Math.max(0.1, hole.r * 0.25));
        if (aligned) continue;
        // A ring (annular pad, eyelet, barrel) concentric with the hole leaves it open.
        const inner = typeof m.part.innerDiameter === 'number' ? m.part.innerDiameter / 2 : null;
        if (m.op.builder === 'ring' && inner !== null && Math.hypot(m.centre[0] - hole.x, m.centre[2] - hole.z) <= 0.1 && inner >= hole.r - EPS) continue;
        errors.push(contacts ? `Operation ${m.index}: contacts are not aligned with PCB hole ${hole.index}` : `Operation ${m.index}: ${String(m.part.type ?? 'part')} blocks PCB hole ${hole.index}`);
      }
    }
    // Conductors (leads, tails, pins, contacts) attach to their bodies by design; they are
    // still checked against holes above, but not reported as body intersections.
    const conductor = (m: { op: any; part: any }) => m.op.builder === 'lead' || /\b(lead|leads|tail|tails|pin|pins|contact|contacts|terminal|leg|legs|wire)\b/i.test(String(m.part.type ?? ''));
    for (let i = 0; i < mounted.length; i++) for (let j = i + 1; j < mounted.length; j++) {
      const a = mounted[i]!, b = mounted[j]!;
      if (conductor(a) || conductor(b)) continue;
      if (ancestors(b.index).has(a.index) || ancestors(a.index).has(b.index)) continue;
      const overlap = [0, 1, 2].every(axis => Math.abs(a.centre[axis]! - b.centre[axis]!) < a.extent[axis]! + b.extent[axis]! - EPS);
      if (overlap) errors.push(`Operations ${a.index} and ${b.index} intersect`);
    }
  });
  return errors;
}
