/**
 * Generated (AI-extracted) component definitions for the web and mobile Hardware Lab.
 *
 * The backend stores the validated geometry and pin contract
 * `labassist.component-geometry/1` in `definition.engineering` (see
 * backend/api/src/generated-catalog/engineering-model.ts). This module is the single
 * client-side interpretation of that contract, shared by the web lab, the mobile
 * picker/wiring code and the mobile WebView viewer, so all of them place pins and
 * resolve connectors identically.
 *
 * Coordinates
 * - Contract: millimetres; origin at the footprint centre on the mounting plane;
 *   +X width (left to right seen from the front), +Y up, +Z toward the front.
 * - Lab scene: the same axes and origin (a part's local group sits on the ground at
 *   y = 0), with 1 scene unit = 20 mm. Conversion is a pure scale: scene = mm / 20.
 *   Stored definitions record their scale in `geometryScale.mmPerSceneUnit` (backend
 *   writes 20); definitions without it are legacy 10 mm/unit and are converted once.
 *   20 mm is the scale of the existing lab: the built-in breadboard has 2.54 mm hole
 *   pitch at 0.125 units, and the built-in HC-SR04 (45 x 20 mm) and Arduino Nano
 *   (45 x 18 mm) are 2.25 x 1.0 and 2.25 x 0.9 units. Generated parts therefore sit at
 *   the same size as the parts they are wired to. (Older generated definitions stored
 *   by the backend before this contract use mm / 10 and keep their approximate model.)
 * - A terminal's `positionMm` is its wire attachment point. The rendered terminal and
 *   the clickable pin target are both placed from this one value.
 */

import { assetOf } from "./componentAsset";

export const GEOMETRY_CONTRACT_VERSION = "labassist.component-geometry/1";
export const MM_PER_SCENE_UNIT = 20;
/** Scale of generated definitions stored before `geometryScale` existed (backend mm / 10). */
export const LEGACY_MM_PER_SCENE_UNIT = 10;

export type EvidenceStatus =
  "DOCUMENTED" | "DERIVED" | "IMAGE_ESTIMATED" | "APPROXIMATE" | "UNKNOWN";
export interface EvidenceRef {
  status: EvidenceStatus;
  sourceIndex: number | null;
  pageNumber?: number;
}
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface Size3 {
  width: number;
  height: number;
  depth: number;
}
export interface MaterialSpec {
  kind: "pcb" | "plastic" | "metal" | "ceramic" | "rubber" | "glass" | "silicone" | "other";
  color: string;
  metalness: number;
  roughness: number;
}
export interface Cutout {
  kind: "hole" | "recess" | "slot" | "opening" | "cavity";
  shape: "box" | "cylinder";
  positionMm: Vec3;
  sizeMm: Size3;
}
export interface BodyPart {
  id: string;
  role: string;
  shape: "box" | "rounded-box" | "cylinder" | "extrusion";
  axis: "x" | "y" | "z";
  sizeMm: Size3;
  cornerRadiusMm: number;
  outlineMm: { x: number; z: number }[];
  positionMm: Vec3;
  rotationDeg: Vec3;
  material: MaterialSpec;
  cutouts: Cutout[];
  evidence: EvidenceRef;
}
export interface Feature {
  id: string;
  kind: string;
  shape: "box" | "rounded-box" | "cylinder" | "ring" | "cone";
  sizeMm: Size3;
  positionMm: Vec3;
  rotationDeg: Vec3;
  material: MaterialSpec;
  label: string | null;
  array: { rows: number; columns: number; pitchMm: number } | null;
  pathMm?: Vec3[];
  repeat?: { count: number; stepMm: Vec3 };
  innerDiameterMm?: number;
  topDiameterMm?: number;
  evidence: EvidenceRef;
}
export interface Marking {
  text: string;
  surface: "top" | "bottom" | "front" | "back" | "left" | "right";
  positionMm: Vec3;
  heightMm: number;
  color: string;
  evidence: EvidenceRef;
}
export type TerminalType =
  | "dip-lead"
  | "smd-lead"
  | "header-pin"
  | "header-socket"
  | "screw-terminal"
  | "wire-lead"
  | "pad"
  | "connector-contact"
  | "spring-contact"
  | "other";
export type Exit = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
export interface Terminal {
  builderPositionMm?: Vec3;
  id: string;
  name: string;
  number: number | null;
  kind: string | null;
  direction: "in" | "out" | "io" | null;
  function: string | null;
  voltage: { nominal: number | null; max: number | null } | null;
  sizeMm?: Size3;
  terminalType: TerminalType;
  positionMm: Vec3;
  exit: Exit;
  pitchMm: number | null;
  featureId: string | null;
  geometryEvidence: EvidenceRef;
  electricalEvidence: EvidenceRef;
  wireable: boolean;
}
export interface Measured {
  valueMm: number | null;
  evidence: EvidenceRef;
}
export interface Engineering {
  buildPlan?: import('./buildPlan').BuildOperation[];
  contract: typeof GEOMETRY_CONTRACT_VERSION;
  identity: {
    canonicalName: string;
    manufacturer: string | null;
    modelNumber: string;
    packageType: string | null;
  };
  dimensions: { width: Measured; height: Measured; depth: Measured; pcbThickness: Measured | null };
  bodies: BodyPart[];
  features: Feature[];
  markings: Marking[];
  terminals: Terminal[];
  quality: {
    geometry: "DOCUMENTED" | "PARTIAL" | "APPROXIMATE";
    electrical: "DOCUMENTED" | "PARTIAL" | "UNKNOWN";
    missingInformation: string[];
    improvements: string[];
  };
}

export type ConnectorKind = "socket" | "header" | "terminal" | "solder" | "unknown";
/** How the physical terminal accepts a wire; independent of what the pin does electrically. */
export const TERMINAL_CONNECTOR: Record<TerminalType, ConnectorKind> = {
  "header-pin": "header",
  "header-socket": "socket",
  "screw-terminal": "terminal",
  "spring-contact": "terminal",
  "dip-lead": "solder",
  "smd-lead": "solder",
  pad: "solder",
  "wire-lead": "solder",
  "connector-contact": "unknown",
  other: "unknown",
};

/** Where a generated pin's position comes from. */
export type PinPositionSource = "documented" | "derived" | "estimated" | "approximate";

/** Fields this module reads and adds; the web and mobile PinDef types are supersets. */
export interface GeneratedPinFields {
  name: string;
  kind: string;
  dir: "in" | "out" | "io";
  voltage?: number | undefined;
  physicalNumber?: number;
  functions?: string;
  position?: [number, number, number];
  /** Stable identifier from the contract (`terminal.id`); survives model replacement. */
  id?: string;
  connector?: ConnectorKind;
  /** True when the terminal's electrical role is not documented: wiring is unconfirmed. */
  unverified?: boolean;
  positionSource?: PinPositionSource;
  terminalType?: TerminalType;
  exit?: Exit;
}
export interface GeneratedDefinitionFields<P extends GeneratedPinFields = GeneratedPinFields> {
  id: string;
  w: number;
  d: number;
  h: number;
  pins: P[];
  engineering?: unknown;
  generation?: { status?: string; missingInformation?: string[] } | undefined;
  spec?:
    | {
        physical?: {
          packageType?: string;
          dimensionsMm?: { width: number; depth: number; height: number };
        };
      }
    | undefined;
  /** Scale the stored w/d/h and pin positions were written with; absent = legacy 10 mm/unit. */
  geometryScale?: { mmPerSceneUnit: number } | undefined;
  /** Set by normalizeGeneratedDefinition. */
  geometry?: "engineered" | "approximate";
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const vecOk = (v: unknown): v is Vec3 =>
  isRecord(v) &&
  finite(v["x"]) &&
  finite(v["y"]) &&
  finite(v["z"]) &&
  Math.abs(v["x"] as number) <= 1000 &&
  Math.abs(v["y"] as number) <= 1000 &&
  Math.abs(v["z"] as number) <= 1000;
const sizeOk = (v: unknown): v is Size3 =>
  isRecord(v) &&
  [v["width"], v["height"], v["depth"]].every(
    (n) => finite(n) && (n as number) > 0 && (n as number) <= 1000,
  );
const colorOk = (v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/**
 * The validated engineering model of a generated definition, or null when it is absent,
 * of another contract version or structurally unusable (any non-finite coordinate,
 * missing body, invalid colour). A null result selects the approximate visual fallback.
 */
export function engineeringOf(def: { engineering?: unknown }): Engineering | null {
  const e = def.engineering;
  if (!isRecord(e) || e["contract"] !== GEOMETRY_CONTRACT_VERSION) return null;
  const bodies = e["bodies"],
    features = e["features"],
    terminals = e["terminals"],
    markings = e["markings"],
    dims = e["dimensions"];
  if (
    !Array.isArray(bodies) ||
    !bodies.length ||
    !Array.isArray(features) ||
    !Array.isArray(terminals) ||
    !Array.isArray(markings) ||
    !isRecord(dims)
  )
    return null;
  const measured = (m: unknown) =>
    isRecord(m) && finite(m["valueMm"]) && (m["valueMm"] as number) > 0;
  if (!measured(dims["width"]) || !measured(dims["height"]) || !measured(dims["depth"]))
    return null;
  const materialOk = (m: unknown) =>
    isRecord(m) && colorOk(m["color"]) && finite(m["metalness"]) && finite(m["roughness"]);
  for (const body of bodies)
    if (
      !isRecord(body) ||
      !vecOk(body["positionMm"]) ||
      !sizeOk(body["sizeMm"]) ||
      !vecOk(body["rotationDeg"]) ||
      !materialOk(body["material"]) ||
      !Array.isArray(body["cutouts"]) ||
      !Array.isArray(body["outlineMm"])
    )
      return null;
    else if (
      (body["cutouts"] as unknown[]).some(
        (c) => !isRecord(c) || !vecOk(c["positionMm"]) || !sizeOk(c["sizeMm"]),
      )
    )
      return null;
    else if (
      (body["outlineMm"] as unknown[]).some(
        (p) => !isRecord(p) || !finite(p["x"]) || !finite(p["z"]),
      )
    )
      return null;
  for (const feature of features)
    if (
      !isRecord(feature) ||
      !vecOk(feature["positionMm"]) ||
      !sizeOk(feature["sizeMm"]) ||
      !vecOk(feature["rotationDeg"]) ||
      !materialOk(feature["material"])
    )
      return null;
  for (const marking of markings)
    if (!isRecord(marking) || !vecOk(marking["positionMm"]) || typeof marking["text"] !== "string")
      return null;
  const ids = new Set<string>();
  for (const terminal of terminals) {
    if (
      !isRecord(terminal) ||
      typeof terminal["id"] !== "string" ||
      typeof terminal["name"] !== "string" ||
      !vecOk(terminal["positionMm"]) ||
      !((terminal["terminalType"] as string) in TERMINAL_CONNECTOR)
    )
      return null;
    if (ids.has(terminal["id"] as string)) return null;
    ids.add(terminal["id"] as string);
  }
  return e as unknown as Engineering;
}

export const mmToScene = (v: Vec3): [number, number, number] => [
  v.x / MM_PER_SCENE_UNIT,
  v.y / MM_PER_SCENE_UNIT,
  v.z / MM_PER_SCENE_UNIT,
];
export const EXIT_VECTOR: Record<Exit, [number, number, number]> = {
  "+x": [1, 0, 0],
  "-x": [-1, 0, 0],
  "+y": [0, 1, 0],
  "-y": [0, -1, 0],
  "+z": [0, 0, 1],
  "-z": [0, 0, -1],
};

/** Standard dual-in-line package geometry (JEDEC MS-001 style), all in millimetres. */
export const DIP_STANDARD = {
  pitchMm: 2.54,
  narrowRowSpacingMm: 7.62,
  wideRowSpacingMm: 15.24,
  shoulderHeightMm: 1.5,
} as const;

/** Pin count of a DIP package name ("PDIP-8", "DIP28", "8-PDIP"), or null for other packages. */
export function dipPinCount(packageType: string | null | undefined): number | null {
  if (!packageType) return null;
  const match = /(?:^|[^a-z])(?:p|c|s)?dip[-\s]?(\d{1,2})\b|\b(\d{1,2})[-\s]?(?:p|c|s)?dip\b/i.exec(
    packageType,
  );
  const count = Number(match?.[1] ?? match?.[2]);
  return Number.isInteger(count) && count >= 4 && count <= 64 && count % 2 === 0 ? count : null;
}

/**
 * Deterministic attachment point of DIP pin `number` (1-based), seen from the top with
 * the pin-1 notch toward −X: pins 1..N/2 run left to right along the front row (+Z),
 * pins N/2+1..N return right to left along the back row (−Z). Rows are 7.62 mm apart
 * (15.24 mm for packages wider than 10 mm), pitch 2.54 mm. The point is on the outer
 * face of the lead, at shoulder height, where a clip or wire attaches.
 */
export function dipPinPositionMm(number: number, count: number, bodyWidthMm?: number): Vec3 {
  const half = count / 2;
  const front = number <= half;
  const slot = front ? number - 1 : count - number;
  const rowSpacing =
    bodyWidthMm && bodyWidthMm > 10
      ? DIP_STANDARD.wideRowSpacingMm
      : DIP_STANDARD.narrowRowSpacingMm;
  return {
    x: (slot - (half - 1) / 2) * DIP_STANDARD.pitchMm,
    y: DIP_STANDARD.shoulderHeightMm,
    z: ((front ? 1 : -1) * rowSpacing) / 2,
  };
}

const sourceFor = (status: EvidenceStatus): PinPositionSource =>
  status === "DOCUMENTED"
    ? "documented"
    : status === "DERIVED"
      ? "derived"
      : status === "IMAGE_ESTIMATED"
        ? "estimated"
        : "approximate";

/**
 * Returns the definition the lab uses for a generated component:
 * - with a valid engineering model: overall size from the documented/estimated
 *   dimensions; each documented pin (stored order, so saved wires keep their indices)
 *   gets the position, stable id, connector and exit of its terminal; terminals whose
 *   electrical role is not documented are appended as `unverified` pins (kind
 *   "passive"), so they can be wired but every such connection is reported as
 *   unconfirmed. A complete set of numbered DIP terminals uses the deterministic
 *   standard layout instead of extracted coordinates.
 * - without one (older generated parts): unchanged, but every pin without a stored
 *   position is marked `positionSource: "approximate"`.
 * Built-in parts are returned unchanged. The function is idempotent.
 */
/** Millimetres per scene unit a stored definition was written with. */
export function storedMmPerSceneUnit(def: {
  geometryScale?: { mmPerSceneUnit: number } | undefined;
}) {
  const value = def.geometryScale?.mmPerSceneUnit;
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : LEGACY_MM_PER_SCENE_UNIT;
}

/** Numbered DIP pin of an older definition (no contract), in scene units; same rule as the backend. */
function legacyDipPosition(number: number, count: number, widthMm: number): [number, number, number] {
  const half = count / 2;
  const row = number <= half ? -1 : 1;
  const slot = number <= half ? number - 1 : count - number;
  return [
    (row * (Math.max(1, widthMm / 2) + 0.635)) / MM_PER_SCENE_UNIT,
    2 / MM_PER_SCENE_UNIT,
    ((slot - (half - 1) / 2) * DIP_STANDARD.pitchMm) / MM_PER_SCENE_UNIT,
  ];
}

export function normalizeGeneratedDefinition<D extends GeneratedDefinitionFields>(def: D): D {
  if (!def.id.startsWith("generated-") || def.geometry) return def;
  // Stored scene sizes are converted to the lab scale exactly once; `geometry` marks the result.
  const factor = storedMmPerSceneUnit(def) / MM_PER_SCENE_UNIT;
  const scaled = (p: [number, number, number]) =>
    [p[0] * factor, p[1] * factor, p[2] * factor] as [number, number, number];
  const geometryScale = { mmPerSceneUnit: MM_PER_SCENE_UNIT };
  const engineering = engineeringOf(def);
  if (!engineering) {
    const physical = def.spec?.physical;
    const dip =
      physical?.packageType === "dip" && def.pins.length >= 2 && def.pins.length % 2 === 0;
    const sized = { ...def, w: def.w * factor, h: def.h * factor, d: def.d * factor };
    return {
      ...sized,
      geometry: "approximate",
      geometryScale,
      // Every pin gets a position on the body; none is placed arbitrarily around it.
      pins: def.pins.map((pin, index) => ({
        ...pin,
        position: pin.position
          ? scaled(pin.position)
          : dip && pin.physicalNumber && pin.physicalNumber <= def.pins.length
            ? legacyDipPosition(
                pin.physicalNumber,
                def.pins.length,
                physical?.dimensionsMm?.width ?? def.w * storedMmPerSceneUnit(def),
              )
            : approximatePinPosition(sized, index),
        positionSource: "approximate" as const,
      })),
    };
  }
  // A ready-made package model brings terminal positions measured on its own mesh; they
  // are used as stored and never replaced by the standard DIP layout.
  const asset = assetOf(engineering);
  const count = dipPinCount(engineering.identity.packageType);
  const numbered =
    !asset &&
    !engineering.buildPlan &&
    count !== null &&
    engineering.terminals.length === count &&
    new Set(engineering.terminals.map((t) => t.number)).size === count &&
    engineering.terminals.every((t) => t.number !== null && t.number >= 1 && t.number <= count);
  const dipBody =
    engineering.bodies.find((body) => body.role === "main-body") ?? engineering.bodies[0]!;
  const terminals = engineering.terminals.map((terminal) =>
    numbered
      ? {
          ...terminal,
          positionMm: dipPinPositionMm(terminal.number!, count!, dipBody.sizeMm.depth),
          exit: (terminal.number! <= count! / 2 ? "+z" : "-z") as Exit,
          terminalType: "dip-lead" as const,
          geometryEvidence: {
            status: "DERIVED" as const,
            sourceIndex: terminal.geometryEvidence.sourceIndex,
          },
        }
      : terminal,
  );
  // Overall size always comes from the millimetre dimensions, never from stored scene units.
  const toScene = (m: Measured) => m.valueMm! / MM_PER_SCENE_UNIT;
  const size = asset
    ? {
        w: (asset.boundsMm.max[0] - asset.boundsMm.min[0]) / MM_PER_SCENE_UNIT,
        h: (asset.boundsMm.max[1] - asset.boundsMm.min[1]) / MM_PER_SCENE_UNIT,
        d: (asset.boundsMm.max[2] - asset.boundsMm.min[2]) / MM_PER_SCENE_UNIT,
      }
    : {
        w: toScene(engineering.dimensions.width),
        h: toScene(engineering.dimensions.height),
        d: toScene(engineering.dimensions.depth),
      };
  const fields = (terminal: Terminal) => ({
    id: terminal.id,
    position: mmToScene(terminal.positionMm),
    connector: TERMINAL_CONNECTOR[terminal.terminalType],
    terminalType: terminal.terminalType,
    exit: terminal.exit,
    positionSource: sourceFor(terminal.geometryEvidence.status),
  });
  const byName = new Map(terminals.map((terminal) => [terminal.name.toLowerCase(), terminal]));
  const used = new Set<string>();
  const pins = def.pins.map((pin, index) => {
    const terminal = byName.get(pin.name.toLowerCase());
    if (!terminal)
      return {
        ...pin,
        position: pin.position
          ? scaled(pin.position)
          : approximatePinPosition({ ...size, pins: def.pins }, index),
        positionSource: "approximate" as const,
      };
    used.add(terminal.id);
    return { ...pin, ...fields(terminal), unverified: !terminal.wireable };
  });
  for (const terminal of terminals) {
    if (used.has(terminal.id)) continue;
    // Geometry-only terminal: physically present, electrical role unknown.
    pins.push({
      name: terminal.name,
      kind: "passive",
      dir: "io",
      ...fields(terminal),
      unverified: true,
    } as unknown as (typeof pins)[number]);
  }
  return {
    ...def,
    ...size,
    geometry: "engineered",
    geometryScale,
    engineering: { ...engineering, terminals },
    pins,
  };
}

/**
 * Approximate attachment point for a generated pin with no position (definitions stored
 * before the geometry contract). Pins are placed on the body itself — along the front
 * edge of its top surface, evenly spaced, at most one header pitch apart — instead of at
 * arbitrary points around it. Such pins are always reported as `positionSource:
 * "approximate"` and stay unwireable (no connector type), so nothing here is presented
 * as a measured position.
 */
export function approximatePinPosition(
  def: { w: number; d: number; h: number; pins: unknown[] },
  index: number,
): [number, number, number] {
  const count = Math.max(def.pins.length, 1);
  const pitch = Math.min((def.w * 0.7) / Math.max(count - 1, 1), DIP_STANDARD.pitchMm / MM_PER_SCENE_UNIT);
  const x = (index - (count - 1) / 2) * (count === 1 ? 0 : pitch);
  const inset = Math.min(0.15, def.d * 0.2);
  return [x, def.h, def.d / 2 - inset];
}

/** Connector kind of a generated pin, from its definition (never from a hard-coded list). */
export function generatedConnector(
  def: { pins: GeneratedPinFields[] },
  index: number,
): ConnectorKind {
  return def.pins[index]?.connector ?? "unknown";
}

/**
 * Index of a saved pin reference in the current definition. A reference that records
 * the stable pin id follows that pin even if a replacement model reorders its pins;
 * otherwise the stored index is used when it still exists. Null means the endpoint is
 * no longer valid.
 */
export function resolvePinIndex(
  def: { pins: GeneratedPinFields[] },
  ref: { pin: number; pinId?: string | undefined },
): number | null {
  if (ref.pinId) {
    if (def.pins[ref.pin]?.id === ref.pinId) return ref.pin;
    const index = def.pins.findIndex((pin) => pin.id === ref.pinId);
    return index >= 0 ? index : null;
  }
  return Number.isInteger(ref.pin) && ref.pin >= 0 && ref.pin < def.pins.length ? ref.pin : null;
}

/**
 * Wires stored by component index (the mobile circuit format). The optional pin ids are
 * the same stable terminal ids the web format stores in `PinRef.pinId`, so both formats
 * identify the same physical terminal.
 */
export interface IndexedWire {
  from: number;
  fromPin: number;
  to: number;
  toPin: number;
  fromPinId?: string | undefined;
  toPinId?: string | undefined;
}

/**
 * Re-points index-based wires that recorded stable pin ids at those pins' current
 * indices. Wires without ids (older circuits) are returned unchanged. Returns the same
 * array when nothing changed, so it is safe inside React state updates.
 */
export function reconcileIndexedWires<W extends IndexedWire>(
  wires: W[],
  definitionOf: (node: number) => { pins: GeneratedPinFields[] } | undefined,
): W[] {
  let changed = false;
  const next = wires.map((wire) => {
    let updated = wire;
    for (const [node, pinKey, idKey] of [
      [wire.from, "fromPin", "fromPinId"],
      [wire.to, "toPin", "toPinId"],
    ] as const) {
      const def = definitionOf(node);
      const pinId = wire[idKey];
      if (!def || !pinId) continue;
      const index = resolvePinIndex(def, { pin: wire[pinKey], pinId });
      const safeIndex = index ?? -1;
      if (safeIndex !== wire[pinKey]) {
        updated = { ...updated, [pinKey]: safeIndex };
        changed = true;
      }
    }
    return updated;
  });
  return changed ? next : wires;
}

/** Plain-language status for the lab UI. */
export function generatedStatusText(def: GeneratedDefinitionFields): string {
  const engineering = def.geometry === "engineered" ? engineeringOf(def) : null;
  if (!engineering)
    return "Approximate visual model: no validated geometry is available, and its pins are not confirmed.";
  const geometry = {
    DOCUMENTED: "Dimensions documented",
    PARTIAL: "Some dimensions estimated",
    APPROXIMATE: "Approximate geometry",
  }[engineering.quality.geometry];
  const electrical = {
    DOCUMENTED: "pin functions documented",
    PARTIAL: "some pin functions unknown",
    UNKNOWN: "pin functions unknown",
  }[engineering.quality.electrical];
  const asset = assetOf(engineering);
  const model = asset
    ? asset.fidelity === "manufacturer-exact"
      ? "Manufacturer 3D model"
      : `Generic ${asset.package} package model`
    : null;
  return `${model ? `${model}; ` : ""}${geometry}; ${electrical}.`;
}

/** Stored verification of a generated component as a short label; the stored value is never upgraded. */
export function generatedVerificationLabel(verification: unknown): string {
  switch (verification) {
    case "ENGINEERING_VERIFIED":
      return "Engineering verified";
    case "VISUALLY_VERIFIED":
      return "Visually verified";
    case "PARTIALLY_VERIFIED":
      return "Partially verified";
    case "PROVISIONAL":
      return "Provisional";
    default:
      return "Unverified";
  }
}
export const isVerifiedGenerated = (verification: unknown) =>
  verification === "ENGINEERING_VERIFIED" || verification === "VISUALLY_VERIFIED";

const PLACEHOLDER = /^(?:unknown|unverified|n\/a|none|-)?$/i;
/** Identity without placeholder values ("Unverified", "Unknown") and without repeating a value another contains. */
export function generatedIdentityText(
  identity?: { manufacturer?: string | null; model?: string | null; variant?: string | null } | null,
): string | null {
  const values = [identity?.manufacturer, identity?.model, identity?.variant]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => value && !PLACEHOLDER.test(value));
  // A value another one already contains ("SEN0193" in "DFRobot SEN0193 v2") is not repeated.
  const parts = values.filter(
    (value, index) =>
      !values.some(
        (other, otherIndex) =>
          otherIndex !== index &&
          other.toLowerCase().includes(value.toLowerCase()) &&
          (other.length > value.length || otherIndex < index),
      ),
  );
  return parts.length ? parts.join(" ") : null;
}

/** "25.4 × 17.78 × 4.63 mm" (width × depth × height, at most two decimals), or null when unknown. */
export function formatDimensionsMm(
  dimensions?: { width: number; depth: number; height: number } | null,
): string | null {
  if (!dimensions) return null;
  const values = [dimensions.width, dimensions.depth, dimensions.height];
  if (!values.every((value) => typeof value === "number" && Number.isFinite(value) && value > 0))
    return null;
  return `${values.map((value) => String(Number(value.toFixed(2)))).join(" × ")} mm`;
}

/** How far the stored dimensions are documented, from the engineering model's own quality. */
export function dimensionsQualifier(def: { engineering?: unknown }): string {
  const quality = engineeringOf(def)?.quality.geometry;
  return quality === "DOCUMENTED"
    ? "documented"
    : quality === "PARTIAL"
      ? "partly estimated"
      : "approximate";
}
