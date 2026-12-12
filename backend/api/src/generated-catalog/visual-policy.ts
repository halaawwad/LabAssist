/**
 * Publication policy for an unresolved visual review. Engineering properties stay strict gates:
 * identity, documented terminals and their mapping, dimensions, orientation, placement, physical
 * connectivity, structure and renderability. Differences that change none of them (colour,
 * material, printed text, surface finish, undocumented package detail, thin surface layers) are
 * recorded as known cosmetic limitations instead of blocking a usable model.
 *
 * The decision uses structured data, fail-closed: the reviewer's proposed corrections show what it
 * would change; any change to an engineering property, and any issue that names an engineering
 * concern, blocks. Deterministic engineering validation still runs afterwards, unchanged.
 */
import type { Correction, VisualIssue, VisualReport } from './visual-review';

export type VisualAssessment = { publishable: boolean; blocking: string[]; cosmetic: VisualIssue[] };
/** Part fields whose change cannot affect identification, dimensions, placement or connectivity. */
const COSMETIC_FIELDS = new Set(['color', 'material', 'metalness', 'roughness', 'label']);
/** Issue wording that always concerns engineering use, whatever corrections accompany it. */
const ENGINEERING_TEXT = /\b(pin ?outs?|pin (order|numbering|names?|labels?)|terminals?|electrical(ly)?|polarity|reversed|mirrored|identity|wrong (component|part|board|model|connector|package)|missing (component|connector|header|chip|ic|terminal|pin|hole|socket)s?|short(ed)? circuit|not connected|disconnected)\b/i;
/** Thickest added feature treated as a surface layer (copper, mask, print): it cannot change fit or contact. */
export const SURFACE_LAYER_MM = 0.1;
export const ENGINEERING_CATEGORIES = ['identity', 'electrical', 'dimensions', 'orientation', 'connectivity', 'structure', 'inventory'] as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const parse = (c: Correction): { ok: boolean; value?: unknown } => { if (c.action === 'remove') return { ok: true }; try { return { ok: true, value: JSON.parse(c.valueJson ?? '') }; } catch { return { ok: false }; } };

/** Why a proposed correction concerns engineering use, or null when it is cosmetic or changes nothing. */
export function engineeringChange(raw: any, c: Correction): string | null {
  const mapped = (part: number) => Array.isArray(raw?.pins) && raw.pins.some((pin: any) => pin?.part === part);
  const { ok, value } = parse(c);
  if (c.action === 'set-markings') return null;
  if (c.action === 'set') {
    if (COSMETIC_FIELDS.has(c.field ?? '')) return null;
    return ok && same(raw?.parts?.[c.part]?.[c.field!], value) ? null : `part ${c.part} ${c.field}`;
  }
  if (c.action === 'set-plan') {
    // A template draws the visual detail of a package or housing; with no terminal mapped to the
    // part it carries no electrical claim.
    if ((c.field === 'template' || c.field === 'parameters') && !mapped(c.part)) return null;
    const op = Array.isArray(raw?.buildPlan) ? raw.buildPlan.find((o: any) => o?.part === c.part) : undefined;
    // Without its own value, an operation takes the part's rotation, and an unparented one its position.
    const effective = op && (op[c.field!] ?? (c.field === 'rotation' || (c.field === 'position' && op.parent == null) ? raw?.parts?.[c.part]?.[c.field!] : undefined));
    return ok && op && same(effective, value) ? null : `part ${c.part} plan ${c.field}`;
  }
  if (c.action === 'add') {
    const size = (value as any)?.size;
    const thin = Array.isArray(size) && size.length === 3 && size.every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0) && size[1] <= SURFACE_LAYER_MM;
    return ok && thin ? null : `added part ${c.part}`;
  }
  return c.action === 'remove' ? `removal of part ${c.part}` : `terminal ${c.part} ${c.field ?? c.action}`;
}

/** Decides whether a reviewed candidate whose remaining differences are all cosmetic may be published. */
export function assessUnresolvedReview(report: VisualReport, reviewedRaw: unknown): VisualAssessment {
  const blocking: string[] = [], cosmetic: VisualIssue[] = [];
  if (report.identity !== 'MATCH') blocking.push(`identity ${report.identity.toLowerCase()}`);
  if (report.verdict === 'INSUFFICIENT_EVIDENCE') blocking.push('insufficient visual evidence');
  for (const issue of report.issues) {
    const category = (issue as VisualIssue & { category?: string }).category;
    const term = ENGINEERING_TEXT.exec(issue.description)?.[0];
    if (issue.severity === 'critical') blocking.push(`critical issue: ${issue.description}`);
    else if (category && category !== 'cosmetic') blocking.push(`${category} issue: ${issue.description}`);
    else if (term) blocking.push(`issue concerns ${term.toLowerCase()}: ${issue.description}`);
    else cosmetic.push(issue);
  }
  for (const correction of report.corrections) { const change = engineeringChange(reviewedRaw, correction); if (change) blocking.push(`reviewer would change ${change}`); }
  return { publishable: blocking.length === 0, blocking, cosmetic };
}
