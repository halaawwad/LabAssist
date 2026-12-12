/**
 * Plain mesh data used by the asset pipeline (no Three.js dependency on the server).
 * Positions are millimetres in the frame named by the caller.
 */
export type Vec3 = [number, number, number];
export interface MeshGroup {
  /** Stable node name, e.g. "body:0" or "terminal:3". */
  name: string;
  /** Linear RGB 0..1. */
  color: Vec3;
  metalness: number;
  roughness: number;
  positions: Float32Array;
  normals: Float32Array | null;
  indices: Uint32Array;
}

export interface Bounds {
  min: Vec3;
  max: Vec3;
}
export const emptyBounds = (): Bounds => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
export function boundsOf(positions: Float32Array | number[], into = emptyBounds()): Bounds {
  for (let i = 0; i < positions.length; i += 3)
    for (let a = 0; a < 3; a++) {
      const v = positions[i + a]!;
      if (v < into.min[a]!) into.min[a] = v;
      if (v > into.max[a]!) into.max[a] = v;
    }
  return into;
}
export const size = (b: Bounds): Vec3 => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
export const centre = (b: Bounds): Vec3 => [(b.max[0] + b.min[0]) / 2, (b.max[1] + b.min[1]) / 2, (b.max[2] + b.min[2]) / 2];

/** Applies p' = M p + t to a copy of the positions (M is a 3x3 row-major matrix). */
export function transformPositions(positions: Float32Array, m: number[], t: Vec3 = [0, 0, 0]): Float32Array {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    out[i] = m[0]! * x + m[1]! * y + m[2]! * z + t[0];
    out[i + 1] = m[3]! * x + m[4]! * y + m[5]! * z + t[1];
    out[i + 2] = m[6]! * x + m[7]! * y + m[8]! * z + t[2];
  }
  return out;
}
export const transformDirections = (normals: Float32Array, m: number[]) => transformPositions(normals, m);

/** Rotation about +Y by a multiple of 90 degrees, as a row-major matrix. */
export function yaw(quarterTurns: number): number[] {
  const q = ((quarterTurns % 4) + 4) % 4;
  const c = [1, 0, -1, 0][q]!, s = [0, 1, 0, -1][q]!;
  // x' = c x + s z ; z' = -s x + c z (right-handed rotation about +Y)
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}
export function multiply(a: number[], b: number[]): number[] {
  const r = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j]! += a[i * 3 + k]! * b[k * 3 + j]!;
  return r;
}

/**
 * Splits a triangle soup into connected pieces. Vertices are welded by position
 * (tolerance `weldMm`), because CAD tessellators duplicate vertices along face seams.
 * Returns triangle index lists per piece, largest first.
 */
export function connectedComponents(positions: Float32Array, indices: Uint32Array, weldMm = 1e-3): number[][] {
  const key = (i: number) =>
    `${Math.round(positions[i * 3]! / weldMm)},${Math.round(positions[i * 3 + 1]! / weldMm)},${Math.round(positions[i * 3 + 2]! / weldMm)}`;
  const welded = new Map<string, number>();
  const id = new Int32Array(positions.length / 3);
  for (let i = 0; i < id.length; i++) {
    const k = key(i);
    let value = welded.get(k);
    if (value === undefined) welded.set(k, (value = welded.size));
    id[i] = value;
  }
  const parent = Array.from({ length: welded.size }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!;
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  for (let t = 0; t < indices.length; t += 3) {
    union(id[indices[t]!]!, id[indices[t + 1]!]!);
    union(id[indices[t]!]!, id[indices[t + 2]!]!);
  }
  const pieces = new Map<number, number[]>();
  for (let t = 0; t < indices.length / 3; t++) {
    const root = find(id[indices[t * 3]!]!);
    let list = pieces.get(root);
    if (!list) pieces.set(root, (list = []));
    list.push(t);
  }
  return [...pieces.values()].sort((a, b) => b.length - a.length);
}

/** A new group containing only the given triangles of `group` (vertices re-indexed). */
export function subGroup(group: MeshGroup, triangles: number[], name: string): MeshGroup {
  const remap = new Map<number, number>();
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  for (const t of triangles)
    for (let k = 0; k < 3; k++) {
      const v = group.indices[t * 3 + k]!;
      let mapped = remap.get(v);
      if (mapped === undefined) {
        remap.set(v, (mapped = remap.size));
        positions.push(group.positions[v * 3]!, group.positions[v * 3 + 1]!, group.positions[v * 3 + 2]!);
        if (group.normals) normals.push(group.normals[v * 3]!, group.normals[v * 3 + 1]!, group.normals[v * 3 + 2]!);
      }
      indices.push(mapped);
    }
  return {
    ...group,
    name,
    positions: new Float32Array(positions),
    normals: group.normals ? new Float32Array(normals) : null,
    indices: new Uint32Array(indices),
  };
}

/** Merges groups that share a material (used when a body is split into many pieces). */
export function mergeGroups(groups: MeshGroup[], name: string): MeshGroup {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const withNormals = groups.every((group) => group.normals);
  for (const group of groups) {
    const base = positions.length / 3;
    positions.push(...group.positions);
    if (withNormals) normals.push(...group.normals!);
    for (const index of group.indices) indices.push(index + base);
  }
  return { ...groups[0]!, name, positions: new Float32Array(positions), normals: withNormals ? new Float32Array(normals) : null, indices: new Uint32Array(indices) };
}

/** Perceived lightness of a linear colour, and whether it reads as bare metal. */
export function looksMetallic(color: Vec3) {
  const [r, g, b] = color;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const lightness = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const saturation = max ? (max - min) / max : 0;
  const gold = r > 0.45 && g > 0.3 && b < g * 0.7;
  return lightness > 0.25 && (saturation < 0.25 || gold);
}
