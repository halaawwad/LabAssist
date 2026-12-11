/**
 * Automatic retrieval and conversion of KiCad package models (Sprint 6 Part 2).
 *
 * After Generate, when the documented package has no stored model, the importer
 * derives the KiCad library path from the package STANDARD (never from a part name),
 * downloads that STEP file at a pinned revision through the secure downloader, converts
 * it in an isolated worker process, maps its terminals from the mesh, and stores the
 * GLB plus a metadata file only when the mapping is complete (MAPPED). Anything else
 * leaves the component on the procedural model.
 *
 * Storage follows the existing local-file convention (reports use REPORT_FILES_ROOT):
 * COMPONENT_ASSETS_ROOT, default `.local/component-models`. Nothing is stored in
 * PostgreSQL; the definition keeps only a reference (SHA-256) to the file.
 */
import { createHash, randomBytes } from "crypto";
import { execFile } from "child_process";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { publicResource } from "../generated-catalog/technical-sources";
import { looksMetallic, mergeGroups, subGroup, transformDirections, transformPositions, type MeshGroup } from "./mesh";
import type { PackageSpec } from "./package-spec";
import { mapPackageTerminals, Z_UP_TO_Y_UP } from "./terminal-mapping";
import { readGlb, writeGlb } from "./glb";
import type { AssetManifestEntry } from "./asset-catalog";

/** Pinned library revision (reviewed licence and layout); override with KICAD_PACKAGES3D_REVISION. */
export const KICAD_REVISION = "706ebf838bc436fbfd8ff19ad9da44e89574bc11";
export const KICAD_LICENSE = {
  spdx: "CC-BY-SA-4.0",
  exception: "KiCad libraries exception (designs using the library are not Adapted Material)",
  attribution: "KiCad Libraries Team and contributors, kicad-packages3D",
  url: "https://gitlab.com/kicad/libraries/kicad-packages3D/-/blob/master/LICENSE.md",
  notice:
    "Converted from the original STEP model: tessellated, reoriented to the LabAssist frame (+Y up, pin 1 front-left), moved to rest on its lowest point, split into body and per-terminal nodes, and stored as GLB in metres. Licensed under CC-BY-SA 4.0.",
  file: "LICENSE-kicad-packages3D.md",
};
export const runtimeAssetDirectory = () => resolve(process.env["COMPONENT_ASSETS_ROOT"] || ".local/component-models");
const revision = () => (/^[0-9a-f]{40}$/.test(process.env["KICAD_PACKAGES3D_REVISION"] ?? "") ? process.env["KICAD_PACKAGES3D_REVISION"]! : KICAD_REVISION);

const SOIC_LENGTH: Record<number, string> = { 8: "4.9", 14: "8.7", 16: "9.9" };
const TSSOP_LENGTH: Record<number, string> = { 8: "3", 14: "5", 16: "5", 20: "6.5", 24: "7.8", 28: "9.7" };
/** KiCad library paths for a standard package (KiCad naming convention), most likely first. */
export function kicadCandidates(spec: PackageSpec): string[] {
  const n = spec.pins;
  switch (spec.family) {
    case "DIP":
      return [`Package_DIP.3dshapes/DIP-${n}_W7.62mm.step`];
    case "SOIC":
      return SOIC_LENGTH[n] ? [`Package_SO.3dshapes/SOIC-${n}_3.9x${SOIC_LENGTH[n]}mm_P1.27mm.step`] : [];
    case "TSSOP":
      return TSSOP_LENGTH[n] ? [`Package_SO.3dshapes/TSSOP-${n}_4.4x${TSSOP_LENGTH[n]}mm_P0.65mm.step`] : [];
    case "TO92":
      return ["Package_TO_SOT_THT.3dshapes/TO-92_Inline.step"];
    case "HEADER":
      return [`Connector_PinHeader_2.54mm.3dshapes/PinHeader_1x${String(n).padStart(2, "0")}_P2.54mm_Vertical.step`];
    default:
      return [];
  }
}

export interface TessellatedMesh {
  positions: number[];
  normals: number[] | null;
  indices: number[];
  color: number[] | null;
  faces: { first: number; last: number; color: number[] | null }[];
}
export type Tessellate = (step: Buffer, timeoutMs: number) => Promise<{ version: string; meshes: TessellatedMesh[] }>;

/** Runs the worker with a time limit, a memory limit and a bounded output. */
export const tessellateInWorker: Tessellate = (step, timeoutMs) =>
  new Promise((done, fail) => {
    const file = join(tmpdir(), `labassist-step-${randomBytes(8).toString("hex")}.step`);
    writeFileSync(file, step, { mode: 0o600 });
    execFile(
      process.execPath,
      ["--max-old-space-size=512", resolve(__dirname, "../../tools/occt-tessellate.cjs"), file],
      { timeout: Math.max(1000, timeoutMs), maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout) => {
        rmSync(file, { force: true });
        if (error) return fail(new Error("STEP conversion failed"));
        try {
          done(JSON.parse(stdout));
        } catch {
          fail(new Error("STEP conversion output unreadable"));
        }
      },
    );
  });

/** Material groups (one per face colour), in the contract axes (+Y up). */
export function groupsFromTessellation(meshes: TessellatedMesh[]): MeshGroup[] {
  const byColour = new Map<string, { colour: [number, number, number]; parts: MeshGroup[] }>();
  for (const mesh of meshes) {
    const source: MeshGroup = {
      name: "source", color: [0.5, 0.5, 0.5], metalness: 0, roughness: 1,
      positions: Float32Array.from(mesh.positions),
      normals: mesh.normals ? Float32Array.from(mesh.normals) : null,
      indices: Uint32Array.from(mesh.indices),
    };
    const faces = mesh.faces.length ? mesh.faces : [{ first: 0, last: mesh.indices.length / 3 - 1, color: mesh.color }];
    for (const face of faces) {
      const colour = (face.color ?? mesh.color ?? [0.5, 0.5, 0.5]).slice(0, 3).map((c) => Math.round(c * 1000) / 1000) as [number, number, number];
      const key = colour.join(",");
      if (!byColour.has(key)) byColour.set(key, { colour, parts: [] });
      const triangles: number[] = [];
      for (let t = face.first; t <= face.last && t < mesh.indices.length / 3; t++) triangles.push(t);
      if (triangles.length) byColour.get(key)!.parts.push(subGroup(source, triangles, key));
    }
  }
  return [...byColour.values()].map(({ colour, parts }, i) => {
    const merged = mergeGroups(parts, `group:${i}`);
    const metal = looksMetallic(colour);
    return {
      ...merged,
      color: colour,
      metalness: metal ? 0.85 : 0,
      roughness: metal ? 0.32 : 0.55,
      positions: transformPositions(merged.positions, Z_UP_TO_Y_UP),
      normals: merged.normals ? transformDirections(merged.normals, Z_UP_TO_Y_UP) : null,
    };
  });
}

/**
 * Converts one KiCad STEP model into a validated asset. Returns the GLB and its manifest
 * entry when the terminal mapping is MAPPED, otherwise the reasons it was refused.
 */
export function assetFromTessellation(
  tessellation: { version: string; meshes: TessellatedMesh[] },
  spec: PackageSpec,
  source: { path: string; revision: string; originalSha256: string; originalBytes: number },
): { glb: Buffer; entry: AssetManifestEntry } | { refused: string[]; status: string } {
  const groups = groupsFromTessellation(tessellation.meshes);
  const pinOne =
    spec.mounting === "tht"
      ? { rule: "cad-origin" as const, footprintXZ: [0, 0] as [number, number], reference: "KiCad library convention: through-hole footprints are anchored at pin 1" }
      : { rule: "top-left" as const, reference: "KiCad library convention: pin 1 at the top-left in the default orientation" };
  const mapping = mapPackageTerminals({ groups, spec, pinOne, boardPlaneY: 0 });
  if (mapping.status !== "MAPPED") return { refused: mapping.issues, status: mapping.status };
  const url = `https://gitlab.com/kicad/libraries/kicad-packages3D/-/blob/${source.revision}/${source.path}`;
  const glb = writeGlb(mapping.groups, { license: KICAD_LICENSE.spdx, source: url, units: "metres" });
  readGlb(glb);
  const sha256 = createHash("sha256").update(glb).digest("hex");
  const all = mapping.groups.flatMap((group) => [...group.positions]);
  const axis = (a: number) => all.filter((_, i) => i % 3 === a);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const entry: AssetManifestEntry = {
    id: `kicad-packages3d:${source.path.replace(/\.step$/, "")}`,
    sha256,
    bytes: glb.length,
    format: "glb",
    fidelity: "package-level",
    package: spec.designation,
    source: { provider: "kicad-packages3d", name: "KiCad 3D model library", url, revision: source.revision, path: source.path, originalFormat: "step", originalSha256: source.originalSha256, originalBytes: source.originalBytes },
    license: KICAD_LICENSE,
    conversion: {
      tool: `occt-import-js@${tessellation.version}`,
      axes: "source Z-up -> +Y up, source +Y -> -Z",
      yawQuarterTurns: mapping.transform.yawQuarterTurns,
      translationMm: mapping.transform.translationMm,
      units: "mm -> m (glTF)",
      groundPlane: "lowest point at y = 0",
      triangles: mapping.measurements.triangles,
      convertedAt: new Date().toISOString(),
    },
    measurements: mapping.measurements as AssetManifestEntry["measurements"],
    boundsMm: {
      min: [round(Math.min(...axis(0))), round(Math.min(...axis(1))), round(Math.min(...axis(2)))],
      max: [round(Math.max(...axis(0))), round(Math.max(...axis(1))), round(Math.max(...axis(2)))],
    },
    terminals: mapping.terminals.map(({ number, node, positionMm, exit }) => ({ number, node, positionMm, exit })),
    mapping: { status: "MAPPED", methods: mapping.methods, checks: mapping.checks, pinOneMarker: mapping.pinOneMarker, issues: mapping.issues },
  };
  return { glb, entry };
}

/** Writes `<sha>.glb` and `<sha>.json` atomically (temporary name, then rename). */
export function storeRuntimeAsset(glb: Buffer, entry: AssetManifestEntry, directory = runtimeAssetDirectory()) {
  mkdirSync(directory, { recursive: true });
  for (const [name, data] of [[`${entry.sha256}.glb`, glb], [`${entry.sha256}.json`, Buffer.from(JSON.stringify(entry, null, 2))]] as const) {
    const temporary = join(directory, `.${name}.${randomBytes(4).toString("hex")}.tmp`);
    writeFileSync(temporary, data, { mode: 0o644 });
    renameSync(temporary, join(directory, name));
  }
}

export interface ImportResult {
  entry: AssetManifestEntry | null;
  /** Plain-language outcome for generation metadata. */
  reason: string | null;
  attempts: { path: string; outcome: string }[];
}

/** Discovers, downloads, converts, maps and stores a KiCad model for `spec`. Never throws. */
export async function importKicadPackageAsset(
  spec: PackageSpec,
  options: { deadline: number; download?: typeof publicResource; tessellate?: Tessellate; directory?: string } = { deadline: Date.now() + 30000 },
): Promise<ImportResult> {
  const attempts: ImportResult["attempts"] = [];
  const candidates = kicadCandidates(spec);
  if (!candidates.length) return { entry: null, reason: `The KiCad library has no model naming rule for ${spec.designation}.`, attempts };
  const rev = revision();
  for (const path of candidates) {
    const remaining = options.deadline - Date.now();
    if (remaining < 5000) {
      attempts.push({ path, outcome: "skipped: time budget" });
      break;
    }
    let step: Buffer;
    try {
      const url = `https://gitlab.com/api/v4/projects/kicad%2Flibraries%2Fkicad-packages3D/repository/files/${encodeURIComponent(path)}/raw?ref=${rev}`;
      step = (await (options.download ?? publicResource)(url, 8_000_000, 2, Math.min(20000, remaining))).body;
    } catch {
      attempts.push({ path, outcome: "not available" });
      continue;
    }
    if (!step.subarray(0, 64).toString("latin1").startsWith("ISO-10303-21;")) {
      attempts.push({ path, outcome: "not a STEP file" });
      continue;
    }
    try {
      const tessellation = await (options.tessellate ?? tessellateInWorker)(step, Math.min(30000, options.deadline - Date.now()));
      const result = assetFromTessellation(tessellation, spec, { path, revision: rev, originalSha256: createHash("sha256").update(step).digest("hex"), originalBytes: step.length });
      if ("refused" in result) {
        attempts.push({ path, outcome: `mapping ${result.status}: ${result.refused.slice(0, 2).join("; ")}` });
        continue;
      }
      storeRuntimeAsset(result.glb, result.entry, options.directory);
      attempts.push({ path, outcome: "imported" });
      return { entry: result.entry, reason: null, attempts };
    } catch {
      attempts.push({ path, outcome: "conversion failed" });
    }
  }
  return { entry: null, reason: `No KiCad ${spec.designation} model could be imported and mapped (${attempts.map((a) => a.outcome).join(", ") || "no attempt"}).`, attempts };
}
