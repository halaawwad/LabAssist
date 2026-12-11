/**
 * Curated, licence-checked package-level 3D assets and their use in generated components.
 *
 * Assets live in `backend/api/assets/component-models/` (GLB files named by SHA-256 plus
 * `manifest.json`); they are produced offline by `tools/import-component-asset.cjs`, which
 * downloads from a permitted source, converts, maps terminals and records licence and
 * conversion metadata. At runtime nothing is downloaded: Generate only selects a
 * manifest entry whose package geometry matches the documented package, and stores a
 * reference to it in the engineering definition. Binaries are never stored in PostgreSQL.
 */
import { createHash } from "crypto";
import { existsSync, readdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import type { EngineeringModel, Terminal } from "../generated-catalog/engineering-model";
import { readGlb } from "./glb";
import { parsePackage, samePackage, type PackageSpec } from "./package-spec";
import type { Exit } from "./terminal-mapping";
import { providerById } from "./asset-sources";
import { runtimeAssetDirectory } from "./kicad-import";

export const ASSET_CONTRACT_VERSION = "labassist.component-asset/1";
export const ASSET_DIRECTORY = resolve(__dirname, "../../assets/component-models");

export interface AssetManifestEntry {
  id: string;
  /** Manufacturer-exact models only: the exact product the model is of (never inferred from a filename). */
  identity?: { manufacturer: string; model: string; revision: string | null };
  sha256: string;
  bytes: number;
  format: "glb";
  fidelity: "package-level" | "manufacturer-exact";
  package: string;
  source: { provider: string; name: string; url: string; revision: string; path: string; originalFormat: string; originalSha256: string; originalBytes: number };
  license: { spdx: string; exception: string | null; attribution: string; url: string; notice: string; file: string };
  conversion: Record<string, unknown>;
  measurements: Record<string, unknown> & { body: { lengthMm: number; widthMm: number; heightMm: number; seatedHeightMm: number | null } | null };
  boundsMm: { min: [number, number, number]; max: [number, number, number] };
  terminals: { number: number; node: string; positionMm: { x: number; y: number; z: number }; exit: Exit }[];
  mapping: { status: "MAPPED"; methods: string[]; checks: Record<string, boolean>; pinOneMarker: string; issues: string[] };
}

/** Reference stored in `engineering.asset`; the client renders it and uses its terminals. */
export interface EngineeringAsset {
  contract: typeof ASSET_CONTRACT_VERSION;
  id: string;
  uri: string;
  sha256: string;
  bytes: number;
  format: "glb";
  fidelity: AssetManifestEntry["fidelity"];
  package: string;
  source: AssetManifestEntry["source"];
  license: Omit<AssetManifestEntry["license"], "file">;
  boundsMm: AssetManifestEntry["boundsMm"];
  measurements: AssetManifestEntry["measurements"];
  terminals: AssetManifestEntry["terminals"];
  mapping: { status: "MAPPED"; methods: string[]; pinOneMarker: string };
}

const SHA = /^[0-9a-f]{64}$/;
let cache: { key: string; entries: (AssetManifestEntry & { directory: string })[]; rejected: string[] } | null = null;
/** Curated assets (repository) and runtime-imported assets (COMPONENT_ASSETS_ROOT). */
export const assetDirectories = () => [process.env["COMPONENT_CURATED_ASSETS_ROOT"] ? resolve(process.env["COMPONENT_CURATED_ASSETS_ROOT"]) : ASSET_DIRECTORY, runtimeAssetDirectory()];

function verify(entry: AssetManifestEntry, directory: string) {
  if (!SHA.test(entry.sha256) || entry.format !== "glb") throw new Error("invalid identity");
  if (!providerById(entry.source?.provider)?.automatedRetrieval) throw new Error("provider not permitted");
  if (entry.mapping?.status !== "MAPPED" || !Array.isArray(entry.terminals) || !entry.terminals.length) throw new Error("terminal mapping incomplete");
  // A package-level model needs a standard package; a manufacturer-exact model needs the exact product identity.
  if (entry.fidelity === "manufacturer-exact" ? !(entry.identity?.manufacturer && entry.identity.model) : !parsePackage(entry.package)) throw new Error(entry.fidelity === "manufacturer-exact" ? "exact identity missing" : "unknown package");
  const bytes = readFileSync(join(directory, `${entry.sha256}.glb`));
  if (bytes.length !== entry.bytes || createHash("sha256").update(bytes).digest("hex") !== entry.sha256) throw new Error("checksum mismatch");
  const nodes = new Set(readGlb(bytes).nodes.map((node) => node.name));
  if (!entry.terminals.every((terminal) => nodes.has(terminal.node))) throw new Error("terminal nodes missing");
}

/**
 * Loads curated entries (`manifest.json`) and runtime entries (`<sha>.json` beside
 * `<sha>.glb`), verifying every file: size, SHA-256, strict GLB structure, a permitted
 * provider and a MAPPED terminal mapping. Invalid entries are dropped and reported,
 * never served.
 */
export function loadAssetManifest(directories: string | string[] = assetDirectories()): { entries: AssetManifestEntry[]; rejected: string[] } {
  const list = Array.isArray(directories) ? directories : [directories];
  const key = list.join("|");
  if (cache?.key === key) return { entries: cache.entries, rejected: cache.rejected };
  const rejected: string[] = [];
  const entries: (AssetManifestEntry & { directory: string })[] = [];
  for (const directory of list) {
    const found: AssetManifestEntry[] = [];
    if (existsSync(join(directory, "manifest.json"))) {
      try {
        const raw = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
        if (Array.isArray(raw?.assets)) found.push(...raw.assets);
      } catch {
        rejected.push(`${directory}: manifest unreadable`);
      }
    }
    if (existsSync(directory))
      for (const file of readdirSync(directory))
        if (/^[0-9a-f]{64}\.json$/.test(file)) {
          try {
            found.push(JSON.parse(readFileSync(join(directory, file), "utf8")));
          } catch {
            rejected.push(`${file}: unreadable`);
          }
        }
    for (const entry of found) {
      try {
        verify(entry, directory);
        if (!entries.some((item) => item.sha256 === entry.sha256 || item.id === entry.id)) entries.push({ ...entry, directory });
      } catch (error) {
        rejected.push(`${String(entry?.id)}: ${error instanceof Error ? error.message : "invalid"}`);
      }
    }
  }
  cache = { key, entries, rejected };
  return { entries, rejected };
}
export function clearAssetCache() {
  cache = null;
}

/** Bytes of a verified asset, or null. Only listed, checksum-matching files are ever served. */
export function assetBytes(sha256: string, directories: string | string[] = assetDirectories()): Buffer | null {
  if (!SHA.test(sha256)) return null;
  const entry = loadAssetManifest(directories).entries.find((item) => item.sha256 === sha256) as (AssetManifestEntry & { directory: string }) | undefined;
  if (!entry) return null;
  const bytes = readFileSync(join(entry.directory, `${entry.sha256}.glb`));
  return createHash("sha256").update(bytes).digest("hex") === entry.sha256 ? bytes : null;
}

export interface AssetSelection {
  entry: AssetManifestEntry | null;
  spec: PackageSpec | null;
  /** Why no asset was used, in plain words (stored in generation metadata). */
  reason: string | null;
  checks: Record<string, boolean>;
}

/**
 * Chooses a package-level asset for an extracted engineering model. The asset must have
 * the same package standard geometry (family, pin count, pitch, rows, row spacing) and,
 * where the documents state dimensions, a body within tolerance of them. A designation
 * or filename alone never selects an asset.
 */
export function selectPackageAsset(engineering: Pick<EngineeringModel, "identity" | "dimensions">, directory: string | string[] = assetDirectories()): AssetSelection {
  const checks: Record<string, boolean> = {};
  const spec = parsePackage(engineering.identity.packageType);
  if (!spec) return { entry: null, spec, reason: "The package is not a supported standard package, so no ready-made model was matched.", checks };
  const candidates = loadAssetManifest(directory).entries.filter((entry) => {
    const assetSpec = parsePackage(entry.package);
    return assetSpec && samePackage(spec, assetSpec);
  });
  checks["packageGeometry"] = candidates.length > 0;
  if (!candidates.length) return { entry: null, spec, reason: `No validated ready-made model is available for ${spec.designation}.`, checks };
  const entry = candidates[0]!;
  const body = entry.measurements.body;
  const documented = (m: { valueMm: number | null; evidence: { status: string } } | null | undefined) => (m && m.valueMm && m.evidence.status === "DOCUMENTED" ? m.valueMm : null);
  const w = documented(engineering.dimensions.width), d = documented(engineering.dimensions.depth), h = documented(engineering.dimensions.height);
  if (body && (w || d)) {
    const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.6, 0.08 * b);
    const planar = [w, d].filter((value): value is number => value !== null);
    // Documents name length and width inconsistently; compare as an unordered pair.
    const fits = planar.length === 2
      ? (close(planar[0]!, body.lengthMm) && close(planar[1]!, body.widthMm)) || (close(planar[0]!, body.widthMm) && close(planar[1]!, body.lengthMm))
      : close(planar[0]!, body.lengthMm) || close(planar[0]!, body.widthMm);
    checks["documentedBody"] = fits;
    if (!fits) return { entry: null, spec, reason: `The documented body (${planar.join(" × ")} mm) does not match the ${spec.designation} model (${body.lengthMm} × ${body.widthMm} mm).`, checks };
  }
  if (body && h) {
    // Datasheets usually state a maximum seated height.
    const seated = body.seatedHeightMm ?? body.heightMm;
    checks["documentedHeight"] = seated <= h + 0.3;
    if (!checks["documentedHeight"]) return { entry: null, spec, reason: `The model is taller (${seated} mm) than the documented height (${h} mm).`, checks };
  }
  return { entry, spec, reason: null, checks };
}

const TERMINAL_TYPE: Record<PackageSpec["family"], Terminal["terminalType"]> = {
  DIP: "dip-lead", SOIC: "smd-lead", TSSOP: "smd-lead", SOT23: "smd-lead", TO92: "wire-lead", HEADER: "header-pin", AXIAL: "wire-lead",
};

export interface AppliedAsset {
  engineering: EngineeringModel;
  applied: boolean;
  reason: string | null;
}

/**
 * Attaches a selected asset to an engineering model. Each mapped lead becomes (or
 * positions) the terminal with the same physical number; positions come from the mesh.
 * Terminals the documents describe but the mapping cannot place, or numbering outside
 * the package, leave the model unchanged (procedural fallback): a partial mapping is
 * never presented as wiring-ready. Leads with no documented function are added as
 * geometry-only terminals: physically connectable, electrically unconfirmed.
 */
/** The engineering reference of a manifest entry (what the client renders and verifies). */
export function engineeringAssetOf(entry: AssetManifestEntry): EngineeringAsset {
  const { file: _file, ...license } = entry.license;
  return {
    contract: ASSET_CONTRACT_VERSION,
    id: entry.id,
    uri: `/v1/catalog/assets/${entry.sha256}.glb`,
    sha256: entry.sha256,
    bytes: entry.bytes,
    format: "glb",
    fidelity: entry.fidelity,
    package: entry.package,
    source: entry.source,
    license,
    boundsMm: entry.boundsMm,
    measurements: entry.measurements,
    terminals: entry.terminals,
    mapping: { status: "MAPPED", methods: entry.mapping.methods, pinOneMarker: entry.mapping.pinOneMarker },
  };
}

/**
 * An exact ready-made model of this very product, from the curated or cached catalog. It is chosen only
 * when its stored identity is exactly the request (manufacturer and designations; a stated revision must
 * match), its terminals are mapped, it is seated on the origin (y-up, bottom at 0), and, where documents
 * state the outer size, its footprint matches within tolerance. A filename or a similar product never matches.
 */
export function selectExactAsset(name: string, documented: { lengthMm: number; widthMm: number } | null, sameIdentity: (request: string, product: string) => boolean, directory: string | string[] = assetDirectories()): { entry: AssetManifestEntry | null; reason: string } {
  const request = name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  for (const entry of loadAssetManifest(directory).entries) {
    if (entry.fidelity !== "manufacturer-exact" || !entry.identity) continue;
    if (!sameIdentity(name, `${entry.identity.manufacturer} ${entry.identity.model}`)) continue;
    const revision = entry.identity.revision?.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (/\brev(?:ision)?\b/i.test(name) && (!revision || !request.includes(revision))) continue;
    if (entry.mapping.status !== "MAPPED" || !entry.terminals.length) continue;
    const [min, max] = [entry.boundsMm.min, entry.boundsMm.max];
    if (Math.abs(min[1]) > 0.5 || max[1] - min[1] <= 0) continue;
    if (documented) {
      const planar = [max[0] - min[0], max[2] - min[2]].sort((a, b) => b - a), stated = [documented.lengthMm, documented.widthMm].sort((a, b) => b - a);
      if (planar.some((value, i) => Math.abs(value - stated[i]!) > Math.max(0.6, 0.05 * stated[i]!))) continue;
    }
    return { entry, reason: "" };
  }
  return { entry: null, reason: "No exact manufacturer model of this product is available in the model catalog." };
}

export function applyPackageAsset(engineering: EngineeringModel, selection: AssetSelection, mechanicalSourceIndex: number | null): AppliedAsset {
  const entry = selection.entry;
  if (!entry || !selection.spec) return { engineering, applied: false, reason: selection.reason };
  const byNumber = new Map(entry.terminals.map((terminal) => [terminal.number, terminal]));
  const unplaced = engineering.terminals.filter((terminal) => terminal.number === null || !byNumber.has(terminal.number));
  if (unplaced.length)
    return { engineering, applied: false, reason: `${unplaced.length} documented terminal(s) have no physical pin number that matches the ${selection.spec.designation} model.` };
  const geometryEvidence = { status: "DERIVED" as const, sourceIndex: mechanicalSourceIndex };
  const usedIds = new Set(engineering.terminals.map((terminal) => terminal.id));
  const terminals: Terminal[] = entry.terminals.map((mapped) => {
    const documented = engineering.terminals.find((terminal) => terminal.number === mapped.number);
    const base: Terminal = documented ?? {
      id: (() => {
        let id = `pin-${mapped.number}`;
        while (usedIds.has(id)) id = `${id}x`;
        usedIds.add(id);
        return id;
      })(),
      name: `Pin ${mapped.number}`,
      number: mapped.number,
      kind: null,
      direction: null,
      function: null,
      voltage: null,
      terminalType: TERMINAL_TYPE[selection.spec!.family],
      positionMm: mapped.positionMm,
      exit: mapped.exit,
      pitchMm: selection.spec!.pitchMm,
      featureId: null,
      geometryEvidence,
      electricalEvidence: { status: "UNKNOWN", sourceIndex: null },
      wireable: false,
    };
    return { ...base, positionMm: { ...mapped.positionMm }, exit: mapped.exit, terminalType: TERMINAL_TYPE[selection.spec!.family], pitchMm: selection.spec!.pitchMm, geometryEvidence };
  });
  const asset = engineeringAssetOf(entry);
  const missing = engineering.quality.missingInformation.filter((item) => !/^No terminals could be identified|^Package indicates/.test(item));
  if (terminals.some((terminal) => !terminal.wireable)) {
    const note = "Some terminals have no documented electrical function; they can be wired physically, but those connections are unconfirmed.";
    if (!missing.includes(note)) missing.push(note);
  }
  missing.push(`The 3D model is a generic ${entry.package} package model (${providerById(entry.source.provider)?.name ?? entry.source.provider}), not a manufacturer-exact model.`);
  return {
    applied: true,
    reason: null,
    engineering: {
      ...engineering,
      terminals,
      asset,
      quality: { ...engineering.quality, missingInformation: missing },
    } as EngineeringModel,
  };
}
