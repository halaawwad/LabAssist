/** Component-asset contract types, free of file-system and network code so pure engineering models can name them. */
import type { Exit } from "./terminal-mapping";

export const ASSET_CONTRACT_VERSION = "labassist.component-asset/1";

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
