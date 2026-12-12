/**
 * Minimal glTF 2.0 binary (GLB) writer and strict reader for converted component meshes.
 *
 * The writer emits only: one buffer embedded in the BIN chunk, float POSITION / NORMAL
 * accessors, unsigned indices, one PBR material per node, and one node per mesh group
 * (named "body:N" / "terminal:N" so leads stay separate). Positions are stored in
 * metres, as glTF requires; the contract and the lab convert metres -> millimetres ->
 * scene units exactly once.
 *
 * The reader accepts exactly that subset and rejects everything else: external URIs,
 * images, textures, extensions, sparse accessors, out-of-range views and oversized meshes.
 */
import type { MeshGroup, Vec3 } from "./mesh";

const GLB_MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;
export const ASSET_LIMITS = { maxBytes: 4_000_000, maxTriangles: 60_000, maxVertices: 120_000, maxNodes: 256 };

const pad4 = (n: number) => (n + 3) & ~3;

export function writeGlb(groups: MeshGroup[], extras: Record<string, unknown> = {}): Buffer {
  const chunks: Buffer[] = [];
  let offset = 0;
  const bufferViews: Record<string, unknown>[] = [], accessors: Record<string, unknown>[] = [];
  const add = (data: Buffer, target: number) => {
    const start = offset;
    chunks.push(data);
    const padding = pad4(data.length) - data.length;
    if (padding) chunks.push(Buffer.alloc(padding));
    offset += data.length + padding;
    bufferViews.push({ buffer: 0, byteOffset: start, byteLength: data.length, target });
    return bufferViews.length - 1;
  };
  const materials: Record<string, unknown>[] = [], meshes: Record<string, unknown>[] = [], nodes: Record<string, unknown>[] = [];
  for (const group of groups) {
    const metres = new Float32Array(group.positions.length);
    for (let i = 0; i < metres.length; i++) metres[i] = group.positions[i]! / 1000;
    const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < metres.length; i += 3)
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, metres[i + a]!);
        max[a] = Math.max(max[a]!, metres[i + a]!);
      }
    const count = metres.length / 3;
    const position = accessors.push({ bufferView: add(Buffer.from(metres.buffer), 34962), componentType: 5126, count, type: "VEC3", min, max }) - 1;
    const attributes: Record<string, number> = { POSITION: position };
    if (group.normals && group.normals.length === group.positions.length) {
      const normals = Float32Array.from(group.normals);
      attributes["NORMAL"] = accessors.push({ bufferView: add(Buffer.from(normals.buffer), 34962), componentType: 5126, count, type: "VEC3" }) - 1;
    }
    const small = count <= 65535;
    const indexData = small ? Buffer.from(Uint16Array.from(group.indices).buffer) : Buffer.from(Uint32Array.from(group.indices).buffer);
    const indices = accessors.push({ bufferView: add(indexData, 34963), componentType: small ? 5123 : 5125, count: group.indices.length, type: "SCALAR" }) - 1;
    const material = materials.push({
      name: group.name,
      pbrMetallicRoughness: { baseColorFactor: [...group.color.map((c) => Math.min(1, Math.max(0, c))), 1], metallicFactor: group.metalness, roughnessFactor: group.roughness },
    }) - 1;
    const mesh = meshes.push({ name: group.name, primitives: [{ attributes, indices, material, mode: 4 }] }) - 1;
    nodes.push({ name: group.name, mesh });
  }
  const json = {
    asset: { version: "2.0", generator: "LabAssist component asset converter", extras },
    scene: 0,
    scenes: [{ name: "component", nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  const jsonBuffer = Buffer.from(JSON.stringify(json), "utf8");
  const jsonPadded = Buffer.concat([jsonBuffer, Buffer.alloc(pad4(jsonBuffer.length) - jsonBuffer.length, 0x20)]);
  const bin = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonPadded.length + 8 + bin.length, 8);
  const chunkHeader = (length: number, type: number) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(length, 0);
    b.writeUInt32LE(type, 4);
    return b;
  };
  return Buffer.concat([header, chunkHeader(jsonPadded.length, JSON_CHUNK), jsonPadded, chunkHeader(bin.length, BIN_CHUNK), bin]);
}

export interface GlbNode {
  name: string;
  positionsMm: Float32Array;
  normals: Float32Array | null;
  indices: Uint32Array;
  color: Vec3;
  metalness: number;
  roughness: number;
}
export class AssetFormatError extends Error {}

/** Strict reader for the subset written above; throws AssetFormatError on anything else. */
export function readGlb(data: Uint8Array): { nodes: GlbNode[]; extras: Record<string, unknown> } {
  const fail = (message: string): never => {
    throw new AssetFormatError(message);
  };
  if (data.length > ASSET_LIMITS.maxBytes) fail("asset too large");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 28 || view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== data.length) fail("not a GLB 2.0 file");
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK || 20 + jsonLength + 8 > data.length) fail("invalid JSON chunk");
  let json: any;
  try {
    json = JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + jsonLength)));
  } catch {
    fail("invalid JSON");
  }
  const binStart = 20 + jsonLength;
  const binLength = view.getUint32(binStart, true);
  if (view.getUint32(binStart + 4, true) !== BIN_CHUNK || binStart + 8 + binLength > data.length) fail("invalid BIN chunk");
  const bin = data.subarray(binStart + 8, binStart + 8 + binLength);
  for (const key of ["images", "textures", "samplers", "extensionsUsed", "extensionsRequired", "animations", "skins", "cameras"])
    if (json[key] !== undefined) fail(`unsupported ${key}`);
  if (!Array.isArray(json.buffers) || json.buffers.length !== 1 || json.buffers[0].uri !== undefined || json.buffers[0].byteLength > binLength) fail("external or invalid buffer");
  if (!Array.isArray(json.nodes) || json.nodes.length > ASSET_LIMITS.maxNodes) fail("invalid nodes");
  let triangles = 0, vertices = 0;
  const accessor = (index: unknown, type: "VEC3" | "SCALAR") => {
    const a = Number.isInteger(index) ? json.accessors?.[index as number] : undefined;
    if (!a || a.type !== type || a.sparse || !Number.isInteger(a.count) || a.count < 0) fail("invalid accessor");
    const v = json.bufferViews?.[a.bufferView];
    const componentSize = a.componentType === 5126 || a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : fail("unsupported component type");
    const width = type === "VEC3" ? 3 : 1;
    if (!v || v.buffer !== 0 || v.byteStride !== undefined || (a.byteOffset ?? 0) !== 0 || !Number.isInteger(v.byteOffset ?? 0) || v.byteLength < a.count * width * (componentSize as number) || (v.byteOffset ?? 0) + v.byteLength > binLength) fail("invalid buffer view");
    const bytes = bin.slice((v.byteOffset ?? 0), (v.byteOffset ?? 0) + a.count * width * (componentSize as number));
    if (type === "VEC3") {
      if (a.componentType !== 5126) fail("positions must be float");
      return new Float32Array(bytes.buffer, bytes.byteOffset, a.count * 3).slice();
    }
    return a.componentType === 5123 ? Uint32Array.from(new Uint16Array(bytes.buffer, bytes.byteOffset, a.count)) : a.componentType === 5125 ? new Uint32Array(bytes.buffer, bytes.byteOffset, a.count).slice() : fail("indices must be unsigned");
  };
  const nodes: GlbNode[] = [];
  for (const node of json.nodes) {
    if (typeof node.name !== "string" || !/^(?:body|terminal):\d{1,3}$/.test(node.name)) fail("unexpected node name");
    if (node.matrix || node.rotation || node.scale || node.translation || node.children || node.extensions) fail("node transforms are not accepted");
    const mesh = json.meshes?.[node.mesh];
    if (!mesh || !Array.isArray(mesh.primitives) || mesh.primitives.length !== 1) fail("invalid mesh");
    const primitive = mesh.primitives[0];
    if ((primitive.mode ?? 4) !== 4 || primitive.extensions || primitive.targets) fail("unsupported primitive");
    const positions = accessor(primitive.attributes?.POSITION, "VEC3") as Float32Array;
    const normals = primitive.attributes?.NORMAL === undefined ? null : (accessor(primitive.attributes.NORMAL, "VEC3") as Float32Array);
    if (normals && normals.length !== positions.length) fail("normal count mismatch");
    const indices = accessor(primitive.indices, "SCALAR") as Uint32Array;
    if (indices.length % 3 || indices.some((i) => i >= positions.length / 3)) fail("invalid indices");
    if (!positions.every(Number.isFinite)) fail("non-finite position");
    triangles += indices.length / 3;
    vertices += positions.length / 3;
    const material = json.materials?.[primitive.material];
    const pbr = material?.pbrMetallicRoughness ?? {};
    const color = Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.slice(0, 3).every((c: unknown) => typeof c === "number" && c >= 0 && c <= 1) ? (pbr.baseColorFactor.slice(0, 3) as Vec3) : ([0.5, 0.5, 0.5] as Vec3);
    const positionsMm = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i++) positionsMm[i] = positions[i]! * 1000;
    nodes.push({
      name: node.name,
      positionsMm,
      normals,
      indices,
      color,
      metalness: typeof pbr.metallicFactor === "number" ? Math.min(1, Math.max(0, pbr.metallicFactor)) : 0,
      roughness: typeof pbr.roughnessFactor === "number" ? Math.min(1, Math.max(0, pbr.roughnessFactor)) : 1,
    });
  }
  if (triangles > ASSET_LIMITS.maxTriangles || vertices > ASSET_LIMITS.maxVertices) fail("mesh too complex");
  return { nodes, extras: typeof json.asset?.extras === "object" && json.asset.extras ? json.asset.extras : {} };
}
