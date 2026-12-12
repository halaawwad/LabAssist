/**
 * Turns a ready-made package mesh into numbered, positioned terminals.
 *
 * Strategies, in the order they are applied (see docs/SPRINT-6-PART-2-HYBRID-ASSETS.md):
 * 1. CAD conventions of the source library (here: KiCad's footprint anchor and pin-1
 *    orientation rules) identify pin 1.
 * 2. The documented package standard (pin count, pitch, rows, numbering direction) is
 *    used to check the arrangement and to number the leads.
 * 3. Mesh analysis finds the leads themselves: metallic material groups are split into
 *    connected pieces; each piece's own vertices give its position, tip and attachment
 *    point. Mesh order is never used as pin order.
 * Every result is validated (count, pitch, row spacing, duplicates, congruence, body
 * size, pin-1 marker agreement). Anything not fully consistent is AMBIGUOUS or FAILED
 * and must not be treated as wiring-ready.
 */
import {
  boundsOf,
  centre,
  connectedComponents,
  emptyBounds,
  looksMetallic,
  mergeGroups,
  multiply,
  size,
  subGroup,
  transformDirections,
  transformPositions,
  yaw,
  type Bounds,
  type MeshGroup,
  type Vec3,
} from "./mesh";
import type { PackageSpec } from "./package-spec";

export type Exit = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
export interface MappedTerminal {
  number: number;
  /** Node name of this lead in the converted asset. */
  node: string;
  /** Wire attachment point on the lead's own surface, millimetres, asset frame. */
  positionMm: { x: number; y: number; z: number };
  exit: Exit;
  /** The lead's free end. */
  tipMm: { x: number; y: number; z: number };
  boundsMm: { min: Vec3; max: Vec3 };
}
export type PinOneRule =
  /** THT libraries anchor the footprint at pin 1: the lead nearest this footprint point is pin 1. */
  | { rule: "cad-origin"; footprintXZ: [number, number]; reference: string }
  /** Pin 1 is the top-left corner lead seen from above in the source frame (min x, min z). */
  | { rule: "top-left"; reference: string };

export interface MappingInput {
  /** Mesh groups in millimetres, already in the contract axes (+Y up, +Z front). */
  groups: MeshGroup[];
  spec: PackageSpec;
  pinOne: PinOneRule;
  /** Height of the mounting (board) plane in the input frame, if the source defines it. */
  boardPlaneY?: number;
  /** Maximum triangles accepted for one asset (mobile budget). */
  maxTriangles?: number;
}
export interface MappingResult {
  status: "MAPPED" | "AMBIGUOUS" | "FAILED";
  groups: MeshGroup[];
  terminals: MappedTerminal[];
  /** Applied transform: yaw quarter turns about +Y, then translation (mm). */
  transform: { yawQuarterTurns: number; translationMm: Vec3 };
  measurements: {
    pitchMm: number | null;
    rowSpacingMm: number | null;
    body: { lengthMm: number; widthMm: number; seatedHeightMm: number | null; heightMm: number } | null;
    overall: { widthMm: number; heightMm: number; depthMm: number } | null;
    seatingPlaneMm: number | null;
    triangles: number;
  };
  checks: Record<string, boolean>;
  pinOneMarker: "agrees" | "conflicts" | "not-detected";
  methods: string[];
  issues: string[];
}

const triangles = (groups: MeshGroup[]) => groups.reduce((n, g) => n + g.indices.length / 3, 0);
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const point = (v: Vec3) => ({ x: r3(v[0]), y: r3(v[1]), z: r3(v[2]) });

interface Lead {
  group: MeshGroup;
  bounds: Bounds;
  /** XZ centroid of the lowest part of the lead: where it meets a board or the table. */
  foot: [number, number];
}
function footOf(group: MeshGroup, bounds: Bounds): [number, number] {
  const limit = bounds.min[1] + Math.max(0.15 * (bounds.max[1] - bounds.min[1]), 0.05);
  let x = 0, z = 0, n = 0;
  for (let i = 0; i < group.positions.length; i += 3)
    if (group.positions[i + 1]! <= limit) {
      x += group.positions[i]!;
      z += group.positions[i + 2]!;
      n++;
    }
  return n ? [x / n, z / n] : [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[2] + bounds.max[2]) / 2];
}

function mergeCoaxial(pieces: MeshGroup[]): MeshGroup[] {
  const info = pieces.map((piece) => {
    const b = boundsOf(piece.positions);
    return { piece, b, cx: (b.min[0] + b.max[0]) / 2, cz: (b.min[2] + b.max[2]) / 2, sx: b.max[0] - b.min[0], sz: b.max[2] - b.min[2] };
  });
  const clusters: (typeof info)[] = [];
  for (const item of info) {
    const cluster = clusters.find((c) => {
      const o = c[0]!;
      const verticalGap = Math.max(o.b.min[1], item.b.min[1]) - Math.min(o.b.max[1], item.b.max[1]);
      return Math.hypot(o.cx - item.cx, o.cz - item.cz) <= 0.1 && Math.abs(o.sx - item.sx) <= 0.1 && Math.abs(o.sz - item.sz) <= 0.1 && verticalGap >= -0.01;
    });
    if (cluster) cluster.push(item);
    else clusters.push([item]);
  }
  return clusters.map((cluster, i) => (cluster.length === 1 ? cluster[0]!.piece : mergeGroups(cluster.map((c) => c.piece), `lead-candidate:merged-${i}`)));
}

/** Candidate lead sets: each metallic group alone, then all metallic groups together. */
function findLeads(groups: MeshGroup[], expected: number) {
  const metallic = groups.filter((group) => looksMetallic(group.color));
  const candidates: MeshGroup[][] = [...metallic.map((group) => [group]), ...(metallic.length > 1 ? [metallic] : [])];
  for (const candidate of candidates) {
    const merged = candidate.length === 1 ? candidate[0]! : mergeGroups(candidate, "leads");
    const pieces = connectedComponents(merged.positions, merged.indices)
      .map((tris, i) => subGroup(merged, tris, `lead-candidate:${i}`))
      // Ignore slivers (marking dots, seam artefacts): a lead has real extent.
      .filter((piece) => {
        const s = size(boundsOf(piece.positions));
        return piece.indices.length >= 12 && Math.max(...s) >= 0.3;
      });
    if (pieces.length === expected) return { leads: pieces, sources: candidate };
    // A pin that passes through a moulded body is often modelled as two coaxial pieces
    // (above and below the plastic). Merge pieces that share one vertical axis.
    const coaxial = mergeCoaxial(pieces);
    if (coaxial.length === expected) return { leads: coaxial, sources: candidate };
  }
  return null;
}

interface Arrangement {
  rowAxis: 0 | 2;
  rows: Lead[][];
  pitch: number;
  rowSpacing: number | null;
}
/** Groups leads into rows along x or z and checks pitch and row spacing against the spec. */
function arrange(leads: Lead[], spec: PackageSpec, issues: string[]): Arrangement | null {
  const results: Arrangement[] = [];
  for (const rowAxis of [0, 2] as const) {
    const cross = rowAxis === 0 ? 1 : 0; // index into foot [x, z]
    const along = rowAxis === 0 ? 0 : 1;
    const sorted = [...leads].sort((a, b) => a.foot[cross] - b.foot[cross]);
    const rows: Lead[][] = [];
    for (const lead of sorted) {
      const row = rows.find((r) => Math.abs(r[0]!.foot[cross] - lead.foot[cross]) < 0.4);
      if (row) row.push(lead);
      else rows.push([lead]);
    }
    if (rows.length !== spec.rows || rows.some((row) => row.length !== spec.pins / spec.rows)) continue;
    for (const row of rows) row.sort((a, b) => a.foot[along] - b.foot[along]);
    const gaps = rows.flatMap((row) => row.slice(1).map((lead, i) => lead.foot[along] - row[i]!.foot[along]));
    if (spec.pins / spec.rows > 1 && !gaps.every((gap) => Math.abs(gap - spec.pitchMm) <= 0.1)) continue;
    // Rows must face each other lead for lead.
    if (rows.length === 2 && !rows[0]!.every((lead, i) => Math.abs(lead.foot[along] - rows[1]![i]!.foot[along]) <= 0.1)) continue;
    const mean = (row: Lead[]) => row.reduce((n, lead) => n + lead.foot[cross], 0) / row.length;
    const rowSpacing = rows.length === 2 ? Math.abs(mean(rows[1]!) - mean(rows[0]!)) : null;
    if (spec.rowSpacingMm && rowSpacing !== null && (rowSpacing < spec.rowSpacingMm.min - 0.1 || rowSpacing > spec.rowSpacingMm.max + 0.1)) {
      issues.push(`row spacing ${rowSpacing.toFixed(2)} mm is outside ${spec.rowSpacingMm.min}-${spec.rowSpacingMm.max} mm`);
      continue;
    }
    results.push({ rowAxis, rows, pitch: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : spec.pitchMm, rowSpacing });
  }
  if (results.length !== 1) {
    issues.push(results.length ? "lead arrangement fits more than one orientation" : `leads do not form ${spec.rows} row(s) of ${spec.pins / spec.rows} at ${spec.pitchMm} mm pitch`);
    return null;
  }
  return results[0]!;
}

/** Point-to-box offset (zero inside). */
const outside = (v: Vec3, b: Bounds): Vec3 => [0, 1, 2].map((a) => (v[a]! < b.min[a]! ? v[a]! - b.min[a]! : v[a]! > b.max[a]! ? v[a]! - b.max[a]! : 0)) as Vec3;

/**
 * Attachment point and exit of one lead, from its own vertices:
 * - a lead whose free end points up (header pins): near the top of the tip, exit +y;
 * - a horizontal lead (gull-wing, axial): at the foot end, exit along it;
 * - a lead that leaves the body downward: halfway down its exposed part; on its outer face
 *   with a horizontal exit when it sits outside the body outline (DIP), otherwise at its
 *   centre with a front exit (TO-92 and similar).
 */
function attachment(lead: MeshGroup, body: Bounds): { position: Vec3; exit: Exit; tip: Vec3 } {
  const p = lead.positions;
  let tip: Vec3 = [p[0]!, p[1]!, p[2]!], best = -1;
  for (let i = 0; i < p.length; i += 3) {
    const v: Vec3 = [p[i]!, p[i + 1]!, p[i + 2]!];
    const o = outside(v, body);
    const d = Math.hypot(...o);
    if (d > best + 1e-6) {
      best = d;
      tip = v;
    }
  }
  const away = outside(tip, body);
  const axis = [0, 1, 2].reduce((a, b) => (Math.abs(away[b]!) > Math.abs(away[a]!) ? b : a), 1);
  const sign = away[axis]! >= 0 ? 1 : -1;
  const near = (test: (v: Vec3) => boolean) => {
    let n = 0;
    const sum: Vec3 = [0, 0, 0];
    const pts: Vec3[] = [];
    for (let i = 0; i < p.length; i += 3) {
      const v: Vec3 = [p[i]!, p[i + 1]!, p[i + 2]!];
      if (!test(v)) continue;
      n++;
      pts.push(v);
      for (let a = 0; a < 3; a++) sum[a]! += v[a]!;
    }
    return { n, mean: (n ? sum.map((s) => s / n) : tip) as Vec3, pts };
  };
  const axisName = (a: number, s: number) => `${s > 0 ? "+" : "-"}${"xyz"[a]}` as Exit;
  if (axis !== 1) {
    const end = near((v) => sign * (v[axis]! - tip[axis]!) >= -0.6);
    return { position: end.mean, exit: axisName(axis, sign), tip };
  }
  if (sign > 0) {
    const top = near((v) => v[1]! >= tip[1] - 0.6);
    return { position: [top.mean[0], tip[1] - 0.3, top.mean[2]], exit: "+y", tip };
  }
  const bodyBottom = body.min[1];
  const y = (tip[1] + bodyBottom) / 2;
  // Long flat faces have vertices only at their corners: use the true cross-section.
  const band = crossSection(lead, 1, y);
  const c = centre(body);
  const all = near(() => true).mean;
  const outward = [0, 2]
    .map((a) => ({ a, offset: all[a]! - c[a]!, half: (body.max[a]! - body.min[a]!) / 2 }))
    .filter((item) => Math.abs(item.offset) > item.half - 0.05)
    .sort((m, n) => Math.abs(n.offset) - n.half - (Math.abs(m.offset) - m.half))[0];
  if (outward && band.n) {
    const s = Math.sign(outward.offset);
    const extreme = Math.max(...band.pts.map((v) => s * v[outward.a]!));
    const face = band.pts.filter((v) => s * v[outward.a]! >= extreme - 0.02);
    // Centre of the face section (not the mean: triangle diagonals add uneven points).
    const position = [0, 1, 2].map((a) => (Math.min(...face.map((v) => v[a]!)) + Math.max(...face.map((v) => v[a]!))) / 2) as Vec3;
    return { position, exit: axisName(outward.a, s), tip };
  }
  const centreOf = (pts: Vec3[]) => [0, 1, 2].map((a) => (Math.min(...pts.map((v) => v[a]!)) + Math.max(...pts.map((v) => v[a]!))) / 2) as Vec3;
  return { position: band.n ? centreOf(band.pts) : all, exit: "+z", tip };
}

/** Points where the triangles of `group` cross the plane `axis = value`. */
export function crossSection(group: MeshGroup, axis: number, value: number) {
  const p = group.positions, idx = group.indices;
  const pts: Vec3[] = [];
  const vertex = (i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [vertex(idx[t]!), vertex(idx[t + 1]!), vertex(idx[t + 2]!)];
    for (let e = 0; e < 3; e++) {
      const a = tri[e]!, b = tri[(e + 1) % 3]!;
      const da = a[axis]! - value, db = b[axis]! - value;
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const f = da / (da - db);
        pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
      } else if (da === 0) pts.push(a);
    }
  }
  const mean = pts.reduce<Vec3>((acc, v) => [acc[0] + v[0] / pts.length, acc[1] + v[1] / pts.length, acc[2] + v[2] / pts.length], [0, 0, 0]);
  return { n: pts.length, pts, mean };
}

/** Body-end asymmetry of dual-row packages: the pin-1 notch adds detail at one end. */
function pinOneMarker(body: MeshGroup[], bodyBounds: Bounds, pinOneX: number): MappingResult["pinOneMarker"] {
  const count = (side: -1 | 1) => {
    let n = 0;
    const end = side < 0 ? bodyBounds.min[0] : bodyBounds.max[0];
    const top = bodyBounds.max[1];
    const midZ = (bodyBounds.min[2] + bodyBounds.max[2]) / 2;
    for (const group of body)
      for (let i = 0; i < group.positions.length; i += 3) {
        const x = group.positions[i]!, y = group.positions[i + 1]!, z = group.positions[i + 2]!;
        if (Math.abs(x - end) <= 1.6 && y >= top - 1.2 && Math.abs(z - midZ) <= 1.6) n++;
      }
    return n;
  };
  const left = count(-1), right = count(1);
  if (Math.max(left, right) < 6 || Math.max(left, right) < 1.5 * Math.max(1, Math.min(left, right))) return "not-detected";
  const markerSide = left > right ? -1 : 1;
  return Math.sign(pinOneX) === markerSide ? "agrees" : "conflicts";
}

export function mapPackageTerminals(input: MappingInput): MappingResult {
  const { spec } = input;
  const issues: string[] = [];
  const methods: string[] = [];
  const checks: Record<string, boolean> = {};
  const total = triangles(input.groups);
  const empty = (status: MappingResult["status"]): MappingResult => ({
    status,
    groups: input.groups,
    terminals: [],
    transform: { yawQuarterTurns: 0, translationMm: [0, 0, 0] },
    measurements: { pitchMm: null, rowSpacingMm: null, body: null, overall: null, seatingPlaneMm: null, triangles: total },
    checks,
    pinOneMarker: "not-detected",
    methods,
    issues,
  });
  checks["triangleBudget"] = total <= (input.maxTriangles ?? 60000);
  if (!checks["triangleBudget"]) {
    issues.push(`mesh has ${total} triangles; the limit is ${input.maxTriangles ?? 60000}`);
    return empty("FAILED");
  }
  const found = findLeads(input.groups, spec.pins);
  checks["terminalCount"] = !!found;
  if (!found) {
    issues.push(`could not separate exactly ${spec.pins} metallic leads`);
    return empty("FAILED");
  }
  methods.push("mesh-analysis:metallic-connected-components");
  const body = input.groups.filter((group) => !found.sources.includes(group));
  checks["bodyPresent"] = body.length > 0;
  if (!body.length) {
    issues.push("no body mesh besides the leads");
    return empty("FAILED");
  }
  const leads: Lead[] = found.leads.map((group) => {
    const bounds = boundsOf(group.positions);
    return { group, bounds, foot: footOf(group, bounds) };
  });
  // Leads must be alike in height and footprint. End leads of moulded packages often have
  // a different shoulder, so the extent along the row is not compared.
  const sizes = leads.map((lead) => size(lead.bounds));
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const height = median(sizes.map((s) => s[1])), thickness = median(sizes.map((s) => Math.min(s[0], s[2])));
  checks["congruentLeads"] = sizes.every((s) => Math.abs(s[1] - height) <= Math.max(0.1 * height, 0.15) && Math.abs(Math.min(s[0], s[2]) - thickness) <= Math.max(0.2 * thickness, 0.1));
  if (!checks["congruentLeads"]) issues.push("leads differ in size; the mesh may include other metal parts");
  const arrangement = arrange(leads, spec, issues);
  checks["arrangement"] = !!arrangement;
  if (!arrangement) return empty("AMBIGUOUS");
  methods.push(`package-geometry:${spec.standard}`);

  // Pin 1 from the source library's documented convention.
  const ends = arrangement.rows.flatMap((row) => (row.length > 1 ? [row[0]!, row[row.length - 1]!] : [row[0]!]));
  let pinOne: Lead | undefined;
  if (input.pinOne.rule === "cad-origin") {
    const [ox, oz] = input.pinOne.footprintXZ;
    const ranked = [...leads].sort((a, b) => Math.hypot(a.foot[0] - ox, a.foot[1] - oz) - Math.hypot(b.foot[0] - ox, b.foot[1] - oz));
    const d0 = Math.hypot(ranked[0]!.foot[0] - ox, ranked[0]!.foot[1] - oz);
    if (d0 <= 0.5 && ends.includes(ranked[0]!)) pinOne = ranked[0];
  } else {
    const ranked = [...ends].sort((a, b) => a.foot[0] + a.foot[1] - (b.foot[0] + b.foot[1]));
    if (ranked.length === 1 || ranked[1]!.foot[0] + ranked[1]!.foot[1] - (ranked[0]!.foot[0] + ranked[0]!.foot[1]) > 0.5) pinOne = ranked[0];
  }
  checks["pinOneIdentified"] = !!pinOne;
  if (!pinOne) {
    issues.push("pin 1 could not be identified from the source library convention");
    return empty("AMBIGUOUS");
  }
  methods.push(`cad-convention:${input.pinOne.reference}`);

  // Number by the package convention, starting at pin 1.
  const rowOf = arrangement.rows.find((row) => row.includes(pinOne!))!;
  const first = rowOf[0] === pinOne ? rowOf : [...rowOf].reverse();
  let ordered: Lead[] = first;
  if (spec.rows === 2) {
    const other = arrangement.rows.find((row) => row !== rowOf)!;
    // The second row starts opposite the last pin of the first row.
    const last = first[first.length - 1]!;
    const along = arrangement.rowAxis === 0 ? 0 : 1;
    const back = Math.abs(other[0]!.foot[along] - last.foot[along]) < Math.abs(other[other.length - 1]!.foot[along] - last.foot[along]) ? other : [...other].reverse();
    ordered = [...first, ...back];
    // Counter-clockwise seen from the top (screen x = x, screen up = -z).
    const corners = [ordered[0]!, ordered[first.length - 1]!, ordered[first.length]!, ordered[ordered.length - 1]!];
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const a = corners[i]!, b = corners[(i + 1) % 4]!;
      area += a.foot[0] * -b.foot[1] - b.foot[0] * -a.foot[1];
    }
    checks["numberingDirection"] = area > 0;
    if (area <= 0) {
      issues.push("pin 1 position contradicts counter-clockwise numbering; the mesh may be mirrored");
      return empty("AMBIGUOUS");
    }
  }
  checks["uniqueNumbers"] = new Set(ordered).size === spec.pins;

  // Orientation: rows along +X, pin 1 at -X (and at the front, +Z, for two rows).
  const pinOneFoot = ordered[0]!.foot, pinTwoFoot = ordered[Math.min(1, ordered.length - 1)]!.foot, lastFoot = ordered[ordered.length - 1]!.foot;
  const rotate2 = (m: number[], f: [number, number]): [number, number] => [m[0]! * f[0] + m[2]! * f[1], m[6]! * f[0] + m[8]! * f[1]];
  let quarter = -1;
  for (let q = 0; q < 4; q++) {
    const m = yaw(q);
    const p1 = rotate2(m, pinOneFoot), p2 = rotate2(m, pinTwoFoot), pn = rotate2(m, lastFoot);
    const alongX = spec.pins === 1 || (p2[0] - p1[0] > 0.5 * spec.pitchMm && Math.abs(p2[1] - p1[1]) < 0.2);
    const front = spec.rows === 1 || p1[1] > pn[1] + 0.5;
    if (alongX && front) {
      quarter = q;
      break;
    }
  }
  checks["orientation"] = quarter >= 0;
  if (quarter < 0) {
    issues.push("no axis-aligned orientation puts pin 1 at the front left");
    return empty("AMBIGUOUS");
  }
  const rotation = yaw(quarter);
  const rotateGroup = (group: MeshGroup, name: string): MeshGroup => ({
    ...group,
    name,
    positions: transformPositions(group.positions, rotation),
    normals: group.normals ? transformDirections(group.normals, rotation) : null,
  });
  let bodyGroups = body.map((group, i) => rotateGroup(group, `body:${i}`));
  let leadGroups = ordered.map((lead, i) => rotateGroup(lead.group, `terminal:${i + 1}`));
  // Origin: centre of the lead footprint; ground: the lowest point (the part rests on it).
  const feet = leadGroups.map((group) => footOf(group, boundsOf(group.positions)));
  const all = emptyBounds();
  for (const group of [...bodyGroups, ...leadGroups]) boundsOf(group.positions, all);
  const fx = feet.map((f) => f[0]), fz = feet.map((f) => f[1]);
  const translation: Vec3 = [-(Math.min(...fx) + Math.max(...fx)) / 2, -all.min[1], -(Math.min(...fz) + Math.max(...fz)) / 2];
  const move = (group: MeshGroup): MeshGroup => ({ ...group, positions: transformPositions(group.positions, [1, 0, 0, 0, 1, 0, 0, 0, 1], translation) });
  bodyGroups = bodyGroups.map(move);
  leadGroups = leadGroups.map(move);

  const bodyBounds = emptyBounds();
  for (const group of bodyGroups) boundsOf(group.positions, bodyBounds);
  const overall = emptyBounds();
  for (const group of [...bodyGroups, ...leadGroups]) boundsOf(group.positions, overall);
  const seatingPlane = input.boardPlaneY === undefined ? null : input.boardPlaneY + translation[1];
  const bodySize = size(bodyBounds);
  const measurements: MappingResult["measurements"] = {
    pitchMm: r3(arrangement.pitch),
    rowSpacingMm: arrangement.rowSpacing === null ? null : r3(arrangement.rowSpacing),
    body: {
      lengthMm: r3(bodySize[0]),
      widthMm: r3(bodySize[2]),
      heightMm: r3(bodySize[1]),
      seatedHeightMm: seatingPlane === null ? null : r3(bodyBounds.max[1] - seatingPlane),
    },
    overall: { widthMm: r3(overall.max[0] - overall.min[0]), heightMm: r3(overall.max[1] - overall.min[1]), depthMm: r3(overall.max[2] - overall.min[2]) },
    seatingPlaneMm: seatingPlane === null ? null : r3(seatingPlane),
    triangles: total,
  };
  const within = (value: number, limits: [number, number] | null, tolerance = 0.15) => !limits || (value >= limits[0] - tolerance && value <= limits[1] + tolerance);
  // Through-hole packages have the leads outside the body: the body is narrower than the rows.
  checks["bodyLength"] = within(bodySize[0], spec.body.length);
  checks["bodyWidth"] = within(bodySize[2], spec.body.width);
  checks["seatedHeight"] = spec.body.seatedHeightMax === null || measurements.body!.seatedHeightMm === null || measurements.body!.seatedHeightMm <= spec.body.seatedHeightMax + 0.15;
  for (const name of ["bodyLength", "bodyWidth", "seatedHeight"])
    if (!checks[name]) issues.push(`${name} ${JSON.stringify(measurements.body)} does not match ${spec.standard}`);

  const terminals: MappedTerminal[] = leadGroups.map((group, i) => {
    const { position, exit, tip } = attachment(group, bodyBounds);
    const bounds = boundsOf(group.positions);
    return { number: i + 1, node: group.name, positionMm: point(position), exit, tipMm: point(tip), boundsMm: { min: bounds.min.map(r3) as Vec3, max: bounds.max.map(r3) as Vec3 } };
  });
  // Every attachment point lies on its own lead and no two leads share one.
  checks["attachmentOnLead"] = terminals.every((terminal) => {
    const b = terminal.boundsMm;
    const p = terminal.positionMm;
    return p.x >= b.min[0] - 0.01 && p.x <= b.max[0] + 0.01 && p.y >= b.min[1] - 0.01 && p.y <= b.max[1] + 0.01 && p.z >= b.min[2] - 0.01 && p.z <= b.max[2] + 0.01;
  });
  checks["distinctAttachments"] = terminals.every((a, i) => terminals.every((b, j) => i === j || Math.hypot(a.positionMm.x - b.positionMm.x, a.positionMm.y - b.positionMm.y, a.positionMm.z - b.positionMm.z) >= 0.5 * spec.pitchMm));
  const marker = spec.rows === 2 ? pinOneMarker(bodyGroups, bodyBounds, terminals[0]!.positionMm.x) : "not-detected";
  checks["pinOneMarker"] = marker !== "conflicts";
  if (marker === "conflicts") issues.push("the body's pin-1 marker is at the other end");
  if (marker === "agrees") methods.push("mesh-analysis:pin-one-marker");

  const status = Object.values(checks).every(Boolean) ? "MAPPED" : "AMBIGUOUS";
  return {
    status,
    groups: [...bodyGroups, ...leadGroups],
    terminals,
    transform: { yawQuarterTurns: quarter, translationMm: translation.map(r3) as Vec3 },
    measurements,
    checks,
    pinOneMarker: marker,
    methods,
    issues,
  };
}

/** Rotation from a Z-up source frame (KiCad, most MCAD) to the contract frame (+Y up, +Z front). */
export const Z_UP_TO_Y_UP = [1, 0, 0, 0, 0, 1, 0, -1, 0];
export { multiply };
