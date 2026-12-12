/**
 * Geometry constraints shared by the backend validator and the production renderer
 * (web, and mobile through its generated bundle). Runtime-neutral; dimensions in mm.
 * A build plan is accepted by the backend exactly when the renderer can construct it.
 */
import { connectorContactPositions, packageContactPositions, type Vector3Tuple } from './assembly-transforms';

export type TemplateParameters = { pinCount?: number; pitchMm?: number; rows?: number; columns?: number; openingMm?: number };
type Size = { width: number; height: number; depth: number };
export const PACKAGE_TEMPLATES = ['dip', 'soic', 'sot', 'qfp', 'qfn', 'lga'] as const;
export const DUAL_ROW_PACKAGES = ['dip', 'soic', 'sot'] as const;
const QUAD = ['qfp', 'qfn', 'lga'];
/** The renderer's existing drawing default when no pitch is given. Never adjusted to fit and never an electrical claim. */
export const DEFAULT_PACKAGE_PITCH_MM = 1.27;

/** Lead pitch a package template is drawn with: the given pitch, unchanged, or the existing default. */
export function packagePitch(template: string, count: number, pitchMm?: number): number {
  if (!Number.isInteger(count) || count < 1 || (template !== 'sot' && count % 2 !== 0)) throw Error(`${template} needs an explicit valid pin count`);
  if (QUAD.includes(template) && count % 4 !== 0) throw Error(`${template} needs a pin count divisible by four`);
  const pitch = pitchMm ?? DEFAULT_PACKAGE_PITCH_MM;
  if (typeof pitch !== 'number' || !Number.isFinite(pitch) || pitch <= 0) throw Error('Invalid package contact layout');
  return pitch;
}

/** Contact layout a template is built with; throws exactly when the renderer cannot build it. */
export function templateContactLayout(template: string, size: Size, parameters: TemplateParameters = {}): { count: number; pitch: number; contacts: Vector3Tuple[] } | null {
  if (![size.width, size.height, size.depth].every(v => Number.isFinite(v) && v > 0)) throw Error('Template requires a positive size');
  if ((PACKAGE_TEMPLATES as readonly string[]).includes(template)) {
    const count = parameters.pinCount as number, pitch = packagePitch(template, count, parameters.pitchMm);
    return { count, pitch, contacts: packageContactPositions(template, count, pitch, size.width, size.height, size.depth) };
  }
  if (template === 'jst' || template === 'usb') {
    const count = parameters.pinCount ?? parameters.columns ?? (template === 'usb' ? 4 : 2);
    if (!Number.isInteger(count) || count < 1) throw Error('Connector contact count is invalid');
    const wall = Math.min(size.width, size.depth, size.height) * 0.12;
    const pitch = parameters.pitchMm ?? (size.width - 3 * wall) / Math.max(count, 2);
    return { count, pitch, contacts: connectorContactPositions(count, size.width, size.height, size.depth, pitch) };
  }
  return null;
}

type Outline = { x: number; z: number }[];
type BoardLike = { shape: string; sizeMm: Size; outlineMm?: Outline };
/** Check the local attachment point, not the entire footprint, against a polygon PCB. */
export function pointOnBoard(body: BoardLike, x: number, z: number): boolean {
  const poly = body.outlineMm ?? [];
  if (body.shape !== 'extrusion' || poly.length < 3) return Math.abs(x) <= body.sizeMm.width / 2 && Math.abs(z) <= body.sizeMm.depth / 2;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    const cross = (x - a.x) * (b.z - a.z) - (z - a.z) * (b.x - a.x);
    if (Math.abs(cross) < 1e-8 && x >= Math.min(a.x, b.x) - 1e-8 && x <= Math.max(a.x, b.x) + 1e-8 && z >= Math.min(a.z, b.z) - 1e-8 && z <= Math.max(a.z, b.z) + 1e-8) return true;
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

type PlanPart = { id: string; sizeMm: Size; shape?: string; outlineMm?: Outline; material?: { kind?: string } };
type PlanOp = { builder: string; partId: string; parent?: number; anchor?: string; position?: [number, number, number]; template?: string; parameters?: TemplateParameters };
/** Every condition under which the renderer's build-plan executor would throw for a validated plan. */
export function buildPlanRenderErrors(model: { bodies: PlanPart[]; features: PlanPart[]; buildPlan?: PlanOp[] }): string[] {
  const errors: string[] = [], parts = [...model.bodies, ...model.features];
  for (const [index, op] of (model.buildPlan ?? []).entries()) {
    const part = parts.find(p => p.id === op.partId);
    if (!part) { errors.push(`Build plan operation ${index} (${op.builder}) cannot construct ${op.partId}`); continue; }
    if (op.template && model.features.includes(part)) {
      try { templateContactLayout(op.template, part.sizeMm, op.parameters); }
      catch (error) { errors.push(`Operation ${index} template ${op.template}: ${error instanceof Error ? error.message : 'cannot be built'}`); }
    }
    if (!op.anchor) continue;
    const parentOp = op.parent == null ? undefined : model.buildPlan![op.parent];
    const parent = parentOp && parts.find(p => p.id === parentOp.partId);
    if (!parent) { errors.push(`Missing anchor geometry at operation ${index}`); continue; }
    const offset = op.position ?? [0, 0, 0];
    if (op.anchor.endsWith('Edge') && parent.outlineMm && parent.shape === 'extrusion') errors.push(`Polygon edge attachment requires an explicit segment at operation ${index}`);
    if ((op.anchor === 'top' || op.anchor === 'bottom') && parent.outlineMm && parent.material?.kind === 'pcb' && !pointOnBoard(parent as BoardLike, offset[0], offset[2])) errors.push(`Attachment point outside PCB at operation ${index}`);
  }
  return errors;
}
