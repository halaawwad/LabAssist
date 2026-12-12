/**
 * Ready-made component models (Sprint 6 Part 2), shared by the web lab and the mobile
 * WebView viewer.
 *
 * A generated definition may carry `engineering.asset`: a reference to a curated,
 * licence-checked GLB served by the LabAssist API (`/v1/catalog/assets/<sha256>.glb`)
 * plus the terminal mapping computed from that mesh. The client:
 * - fetches the bytes only from the API (never a third-party URL) and verifies SHA-256;
 * - parses them with the strict reader below (the same subset the backend writes:
 *   embedded buffer, float positions, unsigned indices, PBR colours; no textures, URIs
 *   or extensions);
 * - registers the parsed mesh, so `buildModel` can draw it synchronously.
 * Until an asset is registered (or if it fails), the procedural model is drawn instead.
 *
 * Units: GLB positions are metres (glTF); they are converted to millimetres here, and
 * to scene units (MM_PER_SCENE_UNIT) only when drawn. Terminal positions in the
 * definition are millimetres in the same frame as the mesh.
 */
export const ASSET_CONTRACT_VERSION = "labassist.component-asset/1";
export const ASSET_URI = /^\/v1\/catalog\/assets\/([0-9a-f]{64})\.glb$/;
export const ASSET_LIMITS = { maxBytes: 4_000_000, maxTriangles: 60_000, maxVertices: 120_000, maxNodes: 256 };

export type AssetExit = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
export interface ComponentAssetRef {
  contract: typeof ASSET_CONTRACT_VERSION;
  id: string;
  uri: string;
  sha256: string;
  bytes: number;
  format: "glb";
  fidelity: "package-level" | "manufacturer-exact";
  package: string;
  source: { provider: string; name: string; url: string; revision: string; path: string };
  license: { spdx: string; exception: string | null; attribution: string; url: string; notice: string };
  boundsMm: { min: [number, number, number]; max: [number, number, number] };
  terminals: { number: number; node: string; positionMm: { x: number; y: number; z: number }; exit: AssetExit }[];
  mapping: { status: "MAPPED"; methods: string[]; pinOneMarker: string };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** The asset reference of a definition's engineering model, or null when absent or unusable. */
export function assetOf(engineering: unknown): ComponentAssetRef | null {
  if (!isRecord(engineering)) return null;
  const asset = engineering["asset"];
  if (!isRecord(asset) || asset["contract"] !== ASSET_CONTRACT_VERSION || asset["format"] !== "glb") return null;
  const uri = typeof asset["uri"] === "string" ? ASSET_URI.exec(asset["uri"]) : null;
  if (!uri || uri[1] !== asset["sha256"]) return null;
  const mapping = asset["mapping"];
  if (!isRecord(mapping) || mapping["status"] !== "MAPPED") return null;
  const terminals = asset["terminals"];
  if (!Array.isArray(terminals) || !terminals.length) return null;
  for (const terminal of terminals) {
    if (!isRecord(terminal) || !Number.isInteger(terminal["number"]) || typeof terminal["node"] !== "string") return null;
    const p = terminal["positionMm"];
    if (!isRecord(p) || !finite(p["x"]) || !finite(p["y"]) || !finite(p["z"])) return null;
  }
  const bounds = asset["boundsMm"];
  if (!isRecord(bounds) || !Array.isArray(bounds["min"]) || !Array.isArray(bounds["max"]) || ![...bounds["min"], ...bounds["max"]].every(finite)) return null;
  return asset as unknown as ComponentAssetRef;
}

export interface AssetNode {
  name: string;
  positionsMm: Float32Array;
  normals: Float32Array | null;
  indices: Uint32Array;
  /** Linear RGB 0..1. */
  color: [number, number, number];
  metalness: number;
  roughness: number;
}
export interface ParsedAsset {
  sha256: string;
  nodes: AssetNode[];
  triangles: number;
}

/** Strict GLB reader; throws on anything outside the subset LabAssist writes. */
export function parseComponentAsset(bytes: ArrayBuffer | Uint8Array, sha256: string): ParsedAsset {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const fail = (message: string): never => {
    throw new Error(`Component model rejected: ${message}`);
  };
  if (data.length > ASSET_LIMITS.maxBytes) fail("too large");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 28 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== data.length) fail("not GLB 2.0");
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLength + 8 > data.length) fail("invalid JSON chunk");
  let json: any;
  try {
    json = JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + jsonLength)));
  } catch {
    fail("invalid JSON");
  }
  const binStart = 20 + jsonLength;
  const binLength = view.getUint32(binStart, true);
  if (view.getUint32(binStart + 4, true) !== 0x004e4942 || binStart + 8 + binLength > data.length) fail("invalid BIN chunk");
  const binOffset = data.byteOffset + binStart + 8;
  for (const key of ["images", "textures", "samplers", "extensionsUsed", "extensionsRequired", "animations", "skins", "cameras"])
    if (json[key] !== undefined) fail(`unsupported ${key}`);
  if (!Array.isArray(json.buffers) || json.buffers.length !== 1 || json.buffers[0].uri !== undefined) fail("external buffer");
  if (!Array.isArray(json.nodes) || json.nodes.length > ASSET_LIMITS.maxNodes) fail("invalid nodes");
  const read = (index: unknown, type: "VEC3" | "SCALAR"): Float32Array | Uint32Array => {
    const a = Number.isInteger(index) ? json.accessors?.[index as number] : undefined;
    if (!a || a.type !== type || a.sparse || !Number.isInteger(a.count) || a.count < 0) return fail("invalid accessor");
    const v = json.bufferViews?.[a.bufferView];
    const size = a.componentType === 5126 || a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : fail("component type");
    const width = type === "VEC3" ? 3 : 1;
    const offset = v?.byteOffset ?? 0;
    if (!v || v.buffer !== 0 || v.byteStride !== undefined || (a.byteOffset ?? 0) !== 0 || offset % size !== 0 || v.byteLength < a.count * width * size || offset + v.byteLength > binLength) return fail("invalid view");
    const slice = data.buffer.slice(binOffset + offset, binOffset + offset + a.count * width * size);
    if (type === "VEC3") return a.componentType === 5126 ? new Float32Array(slice) : fail("float positions required");
    return a.componentType === 5123 ? Uint32Array.from(new Uint16Array(slice)) : a.componentType === 5125 ? new Uint32Array(slice) : fail("unsigned indices required");
  };
  let triangles = 0, vertices = 0;
  const nodes: AssetNode[] = [];
  for (const node of json.nodes) {
    if (typeof node.name !== "string" || !/^(?:body|terminal):\d{1,3}$/.test(node.name)) fail("unexpected node");
    if (node.matrix || node.rotation || node.scale || node.translation || node.children || node.extensions) fail("node transform");
    const primitive = json.meshes?.[node.mesh]?.primitives?.[0];
    if (!primitive || json.meshes[node.mesh].primitives.length !== 1 || (primitive.mode ?? 4) !== 4 || primitive.extensions || primitive.targets) fail("invalid mesh");
    const positions = read(primitive.attributes?.POSITION, "VEC3") as Float32Array;
    const normals = primitive.attributes?.NORMAL === undefined ? null : (read(primitive.attributes.NORMAL, "VEC3") as Float32Array);
    const indices = read(primitive.indices, "SCALAR") as Uint32Array;
    if (indices.length % 3 || (normals && normals.length !== positions.length)) fail("inconsistent mesh");
    const count = positions.length / 3;
    for (let i = 0; i < indices.length; i++) if (indices[i]! >= count) fail("index out of range");
    const positionsMm = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i++) {
      if (!Number.isFinite(positions[i]!)) fail("non-finite position");
      positionsMm[i] = positions[i]! * 1000;
    }
    triangles += indices.length / 3;
    vertices += count;
    const pbr = json.materials?.[primitive.material]?.pbrMetallicRoughness ?? {};
    const color = Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.slice(0, 3).every((c: unknown) => finite(c) && c >= 0 && c <= 1)
      ? (pbr.baseColorFactor.slice(0, 3) as [number, number, number])
      : ([0.5, 0.5, 0.5] as [number, number, number]);
    nodes.push({
      name: node.name,
      positionsMm,
      normals,
      indices,
      color,
      metalness: finite(pbr.metallicFactor) ? Math.min(1, Math.max(0, pbr.metallicFactor)) : 0,
      roughness: finite(pbr.roughnessFactor) ? Math.min(1, Math.max(0, pbr.roughnessFactor)) : 1,
    });
  }
  if (triangles > ASSET_LIMITS.maxTriangles || vertices > ASSET_LIMITS.maxVertices) fail("too complex");
  return { sha256, nodes, triangles };
}

/**
 * SHA-256 of bytes as lowercase hex. Uses Web Crypto when the page is a secure context;
 * otherwise (for example an http:// development origin or about:blank) a small
 * standard implementation, so the checksum is always verified.
 */
export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    // Copy into a plain ArrayBuffer (Web Crypto does not accept shared buffers).
    const digest = await subtle.digest("SHA-256", new Uint8Array(view).slice().buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256Fallback(view);
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
/** FIPS 180-4 SHA-256 (fallback only). */
export function sha256Fallback(message: Uint8Array): string {
  const length = message.length;
  const padded = new Uint8Array(((length + 9 + 63) >> 6) << 6);
  padded.set(message);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(length / 0x20000000), false);
  view.setUint32(padded.length - 4, (length << 3) >>> 0, false);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0; h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0; h[5] = (h[5]! + f) >>> 0; h[6] = (h[6]! + g) >>> 0; h[7] = (h[7]! + hh) >>> 0;
  }
  return [...h].map((x) => x.toString(16).padStart(8, "0")).join("");
}

const registry = new Map<string, ParsedAsset>();
const listeners = new Set<(sha256: string) => void>();
/** The parsed asset for a checksum, if it has been loaded. */
export const componentAsset = (sha256: string) => registry.get(sha256) ?? null;
export function onComponentAsset(listener: (sha256: string) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
/**
 * Verifies and registers asset bytes. Returns false (and registers nothing) when the
 * checksum or the structure does not match; the procedural model is then kept.
 */
export async function registerComponentAsset(sha256: string, bytes: ArrayBuffer | Uint8Array): Promise<boolean> {
  if (registry.has(sha256)) return true;
  try {
    if ((await sha256Hex(bytes)) !== sha256) return false;
    registry.set(sha256, parseComponentAsset(bytes, sha256));
  } catch {
    return false;
  }
  for (const listener of listeners) listener(sha256);
  return true;
}

/**
 * Loads every asset referenced by the given definitions that is not loaded yet, using
 * `fetchAsset` (which must call the LabAssist API). Failures are silent: the part keeps
 * its procedural model, and nothing about the error is shown to students.
 */
export async function loadComponentAssets(
  definitions: { engineering?: unknown }[],
  fetchAsset: (uri: string) => Promise<ArrayBuffer>,
): Promise<string[]> {
  const pending = new Map<string, string>();
  for (const definition of definitions) {
    const asset = assetOf(definition.engineering);
    if (asset && !registry.has(asset.sha256)) pending.set(asset.sha256, asset.uri);
  }
  const loaded: string[] = [];
  await Promise.all(
    [...pending].map(async ([sha, uri]) => {
      try {
        if (await registerComponentAsset(sha, await fetchAsset(uri))) loaded.push(sha);
      } catch {
        /* Procedural fallback stays in place. */
      }
    }),
  );
  return loaded;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Base64 without btoa (React Native / Hermes safe), for passing asset bytes to a WebView. */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (b === undefined ? "=" : B64[(n >> 6) & 63]!) + (c === undefined ? "=" : B64[n & 63]!);
  }
  return out;
}
export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0, value = 0, index = 0;
  for (const char of clean) {
    value = (value << 6) | B64.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, index);
}
