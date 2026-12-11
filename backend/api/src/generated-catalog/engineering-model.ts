/**
 * LabAssist component geometry and pin contract, version 1.
 *
 * This is the structured engineering representation Gemini extracts from retrieved
 * evidence and the Part 2 Three.js renderer consumes. It extends, and is stored next
 * to, the existing `spec.physical` / `pins` definition (which the current lab keeps
 * rendering unchanged), so existing generated components and clients keep working.
 *
 * Coordinate system (all lengths in millimetres, angles in degrees):
 * - origin: centre of the component footprint, on its mounting plane (bottom face);
 * - +X: width, left to right as seen from the front; +Y: height, up; +Z: depth, toward
 *   the viewer (front). Rotations are applied in X, then Y, then Z order;
 * - `positionMm` of a body or feature is its centre; a terminal's `positionMm` is its
 *   connection point (where a wire, jumper or breadboard contact attaches) and `exit`
 *   is the direction a wire leaves it.
 *
 * Every important claim carries an EvidenceRef. Only DOCUMENTED (stated in a retrieved
 * document) and DERIVED (computed deterministically from documented values) are
 * engineering facts; IMAGE_ESTIMATED and APPROXIMATE are visual estimates and must be
 * shown as such. Electrical terminal data (kind, number, function, voltage) is kept
 * only when DOCUMENTED; otherwise the terminal is geometry-only and not wireable.
 */
import type { PinKind } from "./aipm-parts";

export const GEOMETRY_CONTRACT_VERSION = "labassist.component-geometry/1";

export const EVIDENCE_STATUSES = ["DOCUMENTED", "DERIVED", "IMAGE_ESTIMATED", "APPROXIMATE", "UNKNOWN"] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];
export interface EvidenceRef {
  status: EvidenceStatus;
  /** Index into `sources`; required for DOCUMENTED, DERIVED and IMAGE_ESTIMATED. */
  sourceIndex: number | null;
  /** Model-reported PDF page, when supplied; source attribution remains unverified. */
  pageNumber?: number;
  note?: string;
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
export const MATERIAL_KINDS = ["pcb", "plastic", "metal", "ceramic", "rubber", "glass", "silicone", "other"] as const;
export interface MaterialSpec {
  kind: (typeof MATERIAL_KINDS)[number];
  color: string;
  metalness: number;
  roughness: number;
}
export const BODY_SHAPES = ["box", "rounded-box", "cylinder", "extrusion"] as const;
export const BODY_ROLES = ["main-body", "pcb", "housing", "cap", "shaft", "lead-frame", "lens", "other"] as const;
export const CUTOUT_KINDS = ["hole", "recess", "slot", "opening", "cavity"] as const;
export interface Cutout {
  kind: (typeof CUTOUT_KINDS)[number];
  shape: "box" | "cylinder";
  positionMm: Vec3;
  sizeMm: Size3;
}
export interface BodyPart {
  id: string;
  role: (typeof BODY_ROLES)[number];
  /** cylinder: `width` is the diameter and `height` the length along `axis`. */
  shape: (typeof BODY_SHAPES)[number];
  axis: "x" | "y" | "z";
  sizeMm: Size3;
  cornerRadiusMm: number;
  /** extrusion only: polygon in the X/Z plane (mm), extruded along +Y by `sizeMm.height`. */
  outlineMm: { x: number; z: number }[];
  positionMm: Vec3;
  rotationDeg: Vec3;
  material: MaterialSpec;
  cutouts: Cutout[];
  evidence: EvidenceRef;
}
export const FEATURE_KINDS = [
  "ic", "resistor", "capacitor", "inductor", "diode", "transistor", "crystal", "led", "button", "switch",
  "potentiometer", "usb-connector", "barrel-jack", "screw-terminal", "male-header", "female-header", "socket",
  "jst-connector", "display", "sensor-element", "antenna", "rf-shield", "motor-shaft", "fan-blade", "tube",
  "cable", "mounting-hole", "heatsink", "relay", "buzzer", "label", "other",
] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];
export interface Feature {
  id: string;
  kind: FeatureKind;
  shape: "box" | "rounded-box" | "cylinder" | "ring" | "cone";
  sizeMm: Size3;
  positionMm: Vec3;
  rotationDeg: Vec3;
  material: MaterialSpec;
  /** Printed or moulded text on the feature, when visible. */
  label: string | null;
  /** Repeated contacts such as header rows: rows x columns at a pitch. */
  array: { rows: number; columns: number; pitchMm: number } | null;
  /** Path points and repetition offsets are local to the feature centre, in mm. */
  pathMm?: Vec3[];
  repeat?: { count: number; stepMm: Vec3 };
  innerDiameterMm?: number;
  topDiameterMm?: number;
  evidence: EvidenceRef;
}
export const SURFACES = ["top", "bottom", "front", "back", "left", "right"] as const;
export interface Marking {
  text: string;
  surface: (typeof SURFACES)[number];
  positionMm: Vec3;
  heightMm: number;
  color: string;
  evidence: EvidenceRef;
}
export const TERMINAL_TYPES = [
  "dip-lead", "smd-lead", "header-pin", "header-socket", "screw-terminal", "wire-lead", "pad",
  "connector-contact", "spring-contact", "other",
] as const;
export const EXITS = ["+x", "-x", "+y", "-y", "+z", "-z"] as const;
export const PIN_KINDS: PinKind[] = ["power", "ground", "digital", "analog", "pwm", "sda", "scl", "tx", "rx", "spi", "motor", "passive"];
export interface Terminal {
  id: string;
  name: string;
  /** Package or connector pin number; null unless documented. */
  number: number | null;
  kind: PinKind | null;
  /** Original documentary terminology when no safe canonical mapping exists. */
  reportedKind?: string;
  direction: "in" | "out" | "io" | null;
  function: string | null;
  voltage: { nominal: number | null; max: number | null } | null;
  sizeMm?: Size3;
  terminalType: (typeof TERMINAL_TYPES)[number];
  positionMm: Vec3;
  exit: (typeof EXITS)[number];
  pitchMm: number | null;
  /** The feature (header, terminal block, connector) this terminal belongs to. */
  featureId: string | null;
  geometryEvidence: EvidenceRef;
  electricalEvidence: EvidenceRef;
  /** True only when kind and function are documented, so the lab may offer wiring. */
  wireable: boolean;
}
export interface Measured {
  valueMm: number | null;
  evidence: EvidenceRef;
}
export interface ElectricalSpec {
  operatingVoltage: { min: number; max: number; evidence: EvidenceRef } | null;
  ratings: { label: string; value: string; evidence: EvidenceRef }[];
  interfaces: string[];
}
export interface SourceEntry {
  index: number;
  url: string;
  title: string;
  kind: "pdf" | "html" | "image";
  tier: "manufacturer" | "distributor" | "other";
}
export interface EngineeringModel {
  buildPlan?: import('./build-plan').BuildOperation[];
  contract: typeof GEOMETRY_CONTRACT_VERSION;
  units: "mm";
  coordinateSystem: "origin-bottom-centre;x-width-right;y-up;z-front";
  identity: {
    canonicalName: string;
    manufacturer: string | null;
    modelNumber: string;
    packageType: string | null;
    revision: string | null;
    aliases: string[];
  };
  dimensions: { width: Measured; height: Measured; depth: Measured; pcbThickness: Measured | null; toleranceMm: number | null };
  bodies: BodyPart[];
  features: Feature[];
  markings: Marking[];
  terminals: Terminal[];
  electrical: ElectricalSpec;
  sources: SourceEntry[];
  /** Ready-made package model with its mapped terminals (Sprint 6 Part 2), when one matched. */
  asset?: import("../component-assets/asset-catalog").EngineeringAsset;
  quality: {
    geometry: "DOCUMENTED" | "PARTIAL" | "APPROXIMATE";
    electrical: "DOCUMENTED" | "PARTIAL" | "UNKNOWN";
    /** Visual accuracy, separate from electrical completeness. */
    visual: "EXACT_ASSET" | "PACKAGE_ASSET" | "PROCEDURAL";
    /** Every expected terminal has a documented or derived position and at least one is wireable. */
    wiringReady: boolean;
    /** Which information is missing or estimated, in plain words. */
    missingInformation: string[];
    /** Evidence that would improve accuracy. */
    improvements: string[];
  };
}

// ---------------------------------------------------------------------------------
// Gemini response schema. Kept flat (no unions, few nesting levels) so it stays
// within the structured-output limits; the validator below enforces the rules.
// ---------------------------------------------------------------------------------
const num = { type: "number" };
const str = { type: "string" };
const vec3 = { type: "object", properties: { x: num, y: num, z: num }, required: ["x", "y", "z"], additionalProperties: false };
const size3 = { type: "object", properties: { width: num, height: num, depth: num }, required: ["width", "height", "depth"], additionalProperties: false };
const evidenceSchema = {
  type: "object",
  properties: { status: { type: "string", enum: [...EVIDENCE_STATUSES] }, sourceIndex: { type: ["integer", "null"] }, pageNumber: {type:["integer", "null"]} },
  required: ["status", "sourceIndex"],
  additionalProperties: false,
};
const materialSchema = {
  type: "object",
  properties: { kind: { type: "string", enum: [...MATERIAL_KINDS] }, color: str, metalness: num, roughness: num },
  required: ["kind", "color", "metalness", "roughness"],
  additionalProperties: false,
};
const measuredSchema = {
  type: "object",
  properties: { valueMm: { type: ["number", "null"] }, evidence: evidenceSchema },
  required: ["valueMm", "evidence"],
  additionalProperties: false,
};

export const engineeringSchema = {
  type: "object",
  properties: {
    identity: {
      type: "object",
      properties: {
        canonicalName: str,
        manufacturer: { type: ["string", "null"] },
        modelNumber: str,
        packageType: { type: ["string", "null"] },
        revision: { type: ["string", "null"] },
        aliases: { type: "array", maxItems: 6, items: str },
      },
      required: ["canonicalName", "manufacturer", "modelNumber", "packageType", "revision", "aliases"],
      additionalProperties: false,
    },
    dimensions: {
      type: "object",
      properties: { width: measuredSchema, height: measuredSchema, depth: measuredSchema, pcbThickness: { ...measuredSchema, type: ["object", "null"] }, toleranceMm: { type: ["number", "null"] } },
      required: ["width", "height", "depth", "pcbThickness", "toleranceMm"],
      additionalProperties: false,
    },
    bodies: {
      type: "array",
      maxItems: 24,
      items: {
        type: "object",
        properties: {
          id: str,
          role: { type: "string", enum: [...BODY_ROLES] },
          shape: { type: "string", enum: [...BODY_SHAPES] },
          axis: { type: "string", enum: ["x", "y", "z"] },
          sizeMm: size3,
          cornerRadiusMm: num,
          outlineMm: { type: "array", maxItems: 32, items: { type: "object", properties: { x: num, z: num }, required: ["x", "z"], additionalProperties: false } },
          positionMm: vec3,
          rotationDeg: vec3,
          material: materialSchema,
          cutouts: {
            type: "array",
            maxItems: 16,
            items: {
              type: "object",
              properties: { kind: { type: "string", enum: [...CUTOUT_KINDS] }, shape: { type: "string", enum: ["box", "cylinder"] }, positionMm: vec3, sizeMm: size3 },
              required: ["kind", "shape", "positionMm", "sizeMm"],
              additionalProperties: false,
            },
          },
          evidence: evidenceSchema,
        },
        required: ["id", "role", "shape", "axis", "sizeMm", "cornerRadiusMm", "outlineMm", "positionMm", "rotationDeg", "material", "cutouts", "evidence"],
        additionalProperties: false,
      },
    },
    features: {
      type: "array",
      maxItems: 80,
      items: {
        type: "object",
        properties: {
          id: str,
          kind: { type: "string", enum: [...FEATURE_KINDS] },
          shape: { type: "string", enum: ["box", "rounded-box", "cylinder", "ring", "cone"] },
          sizeMm: size3,
          positionMm: vec3,
          rotationDeg: vec3,
          material: materialSchema,
          label: { type: ["string", "null"] },
          array: {
            type: ["object", "null"],
            properties: { rows: { type: "integer" }, columns: { type: "integer" }, pitchMm: num },
            required: ["rows", "columns", "pitchMm"],
            additionalProperties: false,
          },
          pathMm: { type: "array", items: vec3, minItems: 2, maxItems: 32 },
          repeat: { type: "object", properties: { count: { type: "integer", minimum: 2, maximum: 64 }, stepMm: vec3 }, required: ["count", "stepMm"], additionalProperties: false },
          innerDiameterMm: num,
          topDiameterMm: num,
          evidence: evidenceSchema,
        },
        required: ["id", "kind", "shape", "sizeMm", "positionMm", "rotationDeg", "material", "label", "array", "evidence"],
        additionalProperties: false,
      },
    },
    markings: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        properties: { text: str, surface: { type: "string", enum: [...SURFACES] }, positionMm: vec3, heightMm: num, color: str, evidence: evidenceSchema },
        required: ["text", "surface", "positionMm", "heightMm", "color", "evidence"],
        additionalProperties: false,
      },
    },
    terminals: {
      type: "array",
      maxItems: 64,
      items: {
        type: "object",
        properties: {
          id: str,
          name: str,
          number: { type: ["integer", "null"] },
          kind: { type: ["string", "null"], enum: [...PIN_KINDS, null] },
          direction: { type: ["string", "null"], enum: ["in", "out", "io", null] },
          function: { type: ["string", "null"] },
          voltageNominal: { type: ["number", "null"] },
          voltageMax: { type: ["number", "null"] },
          terminalType: { type: "string", enum: [...TERMINAL_TYPES] },
          positionMm: vec3,
          exit: { type: "string", enum: [...EXITS] },
          pitchMm: { type: ["number", "null"] },
          featureId: { type: ["string", "null"] },
          geometryEvidence: evidenceSchema,
          electricalEvidence: evidenceSchema,
        },
        required: ["id", "name", "number", "kind", "direction", "function", "voltageNominal", "voltageMax", "terminalType", "positionMm", "exit", "pitchMm", "featureId", "geometryEvidence", "electricalEvidence"],
        additionalProperties: false,
      },
    },
    electrical: {
      type: "object",
      properties: {
        operatingVoltage: {
          type: ["object", "null"],
          properties: { min: num, max: num, evidence: evidenceSchema },
          required: ["min", "max", "evidence"],
          additionalProperties: false,
        },
        ratings: {
          type: "array",
          maxItems: 16,
          items: { type: "object", properties: { label: str, value: str, evidence: evidenceSchema }, required: ["label", "value", "evidence"], additionalProperties: false },
        },
        interfaces: { type: "array", maxItems: 8, items: str },
      },
      required: ["operatingVoltage", "ratings", "interfaces"],
      additionalProperties: false,
    },
    improvements: { type: "array", maxItems: 6, items: str },
  },
  required: ["identity", "dimensions", "bodies", "features", "markings", "terminals", "electrical", "improvements"],
  additionalProperties: false,
};

/** Instructions for the engineering part of the extraction prompt. */
export const ENGINEERING_INSTRUCTIONS = `Also return engineering: a structured geometry and terminal model for a Three.js renderer.
Coordinates are millimetres. Origin is the centre of the footprint on the mounting plane (bottom face); +x is width (left to right seen from the front), +y is up, +z is toward the front. positionMm is a centre; a terminal's positionMm is the point where a wire attaches. Rotations are degrees.
- bodies: the real physical construction with one entry per distinct section (PCB, plastic package, metal can, housing, motor shaft...). Use shape box, rounded-box (with cornerRadiusMm), cylinder (width = diameter, height = length along axis) or extrusion (outlineMm polygon in the x/z plane). Add cutouts for holes, recesses, slots, openings and connector cavities. Do not force a PCB onto a part that has none.
- features: visible sub-components with their own position, size, rotation and material: ICs, resistors, capacitors, LEDs, buttons, switches, potentiometers, USB and barrel connectors, screw terminals, male or female headers (use array rows/columns/pitchMm), sockets, displays, sensor elements, antennas, shafts, fan blades, tubes, cables, mounting holes, heatsinks, labels.
- Treat the response as a complete 3D construction plan, not a short summary. Inspect all available views of the exact component. Enumerate each visible housing section, board, connector shell, internal connector opening, switch, chip, passive part, fastener, wire, label and distinct colour/material surface separately; preserve their relative sizes, positions and orientations. Represent details using multiple bodies or features when they have different materials or shapes. For board modules include every visibly distinguishable major part and repeated rows; do not replace an assembly with a single box or omit visible detail merely because the datasheet does not specify its dimensions. Use IMAGE_ESTIMATED and cite the matching image for dimensions and positions estimated from an image; use APPROXIMATE only when no source supports the detail. Never mark visual estimates as DOCUMENTED. Use only visible or stated markings.
- For holes and openings, put separate cutouts on the body that contains them; their positions are local to that body's centre. For curved or hollow details, features can use shape ring with innerDiameterMm (outside diameter is sizeMm.width and thickness is sizeMm.height), or cone with topDiameterMm (bottom diameter is sizeMm.width). Only use these shapes when those parameters can be determined or explicitly estimated from the reference. Use body extrusion outlines for irregular mechanical profiles. Use multiple features for visible layers and avoid covering openings with a solid decorative surface.
- For a visible cable or lead with a known path, optionally provide pathMm as 2-32 points in millimetres relative to the feature centre and before feature rotation. For identical repeated geometric parts, optionally give repeat.count and repeat.stepMm (local offset between adjacent centres); positionMm is the centre of the whole sequence and sizeMm is the size of one part. Use only when supported by the evidence and mark estimates accordingly. Do not use repeat to invent electrical terminals.
- Axial fans: describe the frame as a housing with a through opening and mounting holes, and the rotor as a fan-blade feature. Record a blade count in array.columns only when it can be counted from the exact variant's image or drawing, with rows=1 and pitchMm=0 (radial blades have no linear pitch); otherwise leave array null. Specify the frame axis, wire exits, and evidence for each estimated feature. Do not represent an axial fan as a solid box.
- markings: printed text actually visible on the part (model, manufacturer, pin labels).
- materials: realistic colours (#RRGGBB); metalness 0-1 (1 for bare metal, 0 for plastic); roughness 0-1.
- terminals: every physical terminal (package leads, header pins, screw terminals, wire leads, pads). Give kind, number, direction, function and voltages only from the pinout or electrical tables of the documents, with electricalEvidence DOCUMENTED and its sourceIndex; otherwise set them null and electricalEvidence UNKNOWN. Never infer a pin number from list order or guess a function from a name.
- Inspect the package pin-configuration diagram and pin table in the attached PDF documents before deciding terminals are absent. For an IC package with documented numbered leads, return each documented pin as a terminal, including the pin number and function from the same package diagram; derive positions only from the corresponding documented mechanical dimensions. If the evidence does not support this, leave the uncertain details unknown and explain what is missing. Do not describe IC leads as a male-header feature.
- evidence for every claim: DOCUMENTED = stated in the numbered document (give sourceIndex); DERIVED = computed from documented values (give the sourceIndex of those values), for example pin positions from a documented pitch; IMAGE_ESTIMATED = estimated from the numbered image (give its sourceIndex); APPROXIMATE = a plausible visual estimate with no source; UNKNOWN = not available. Never mark an estimate DOCUMENTED.
- Page numbers are recorded separately from the pin table; do not add them here.
- Use only measurements of the exact requested variant and package. Never combine dimensions or pinouts of different packages or variants (for example PDIP and SOIC versions of the same chip).
- electrical: operating voltage and a few essential ratings (supply current, output current, logic levels, power) with evidence; interfaces such as I2C, SPI, UART, 1-Wire, PWM, analog.
- improvements: up to 6 short phrases naming the evidence that would improve accuracy (for example "mechanical drawing with header positions").`;

// ---------------------------------------------------------------------------------
// Deterministic validation.
// ---------------------------------------------------------------------------------
export interface EngineeringCheck {
  value: EngineeringModel | null;
  repaired: string[];
  rejected: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const hasLink = (value: string) => /https?:\/\/|www\./i.test(value);
const COLOR = /^#[0-9a-f]{6}$/i;
const ID = /^[A-Za-z0-9_.:-]{1,40}$/;
/** Largest coordinate accepted: leads and cables may extend beyond the body. */
const MAX_COORD = 1000;

export interface EngineeringContext {
  sources: SourceEntry[];
  rejectedImageSourceIndices?: number[];
  canonicalName: string;
  manufacturer: string | null;
  modelNumber: string;
}

/**
 * Validates and normalizes Gemini's engineering answer. Structural problems reject it;
 * claims whose evidence does not resolve to a retrieved source are downgraded to
 * APPROXIMATE (geometry) or removed (electrical terminal data), and recorded as repairs.
 */
export function validateEngineeringModel(raw: unknown, ctx: EngineeringContext): EngineeringCheck {
  const repaired = new Set<string>();
  const rejected: string[] = [];
  const fail = (reason: string): EngineeringCheck => ({ value: null, repaired: [...repaired], rejected: [...rejected, reason] });
  if (!isRecord(raw)) return fail("engineering is not an object");

  const evidence = (value: unknown, path: string): EvidenceRef => {
    if (!isRecord(value) || !EVIDENCE_STATUSES.includes(value["status"] as EvidenceStatus)) {
      repaired.add(`${path}: missing evidence marked UNKNOWN`);
      return { status: "UNKNOWN", sourceIndex: null };
    }
    const status = value["status"] as EvidenceStatus;
    const index = value["sourceIndex"];
    const source = Number.isInteger(index) ? ctx.sources[index as number] : undefined;
    if (status === "DOCUMENTED" || status === "DERIVED") {
      if (source && source.kind !== "image") {
        const page = value["pageNumber"];
        return { status, sourceIndex: index as number, ...(source.kind === "pdf" && Number.isInteger(page) && (page as number) > 0 && (page as number) <= 1000 ? {pageNumber: page as number} : {}) };
      }
      repaired.add(`${path}: unsupported ${status.toLowerCase()} claim downgraded`);
      return { status: "APPROXIMATE", sourceIndex: null };
    }
    if (status === "IMAGE_ESTIMATED") {
      if (source && source.kind === "image" && !ctx.rejectedImageSourceIndices?.includes(index as number)) return { status, sourceIndex: index as number };
      repaired.add(`${path}: image estimate without an image downgraded`);
      return { status: "APPROXIMATE", sourceIndex: null };
    }
    return { status, sourceIndex: source ? (index as number) : null };
  };
  const vec = (value: unknown): Vec3 | null =>
    isRecord(value) && [value["x"], value["y"], value["z"]].every((n) => finite(n) && Math.abs(n as number) <= MAX_COORD)
      ? { x: value["x"] as number, y: value["y"] as number, z: value["z"] as number }
      : null;
  const size = (value: unknown, min = 0.05): Size3 | null =>
    isRecord(value) && [value["width"], value["height"], value["depth"]].every((n) => finite(n) && (n as number) >= min && (n as number) <= MAX_COORD)
      ? { width: value["width"] as number, height: value["height"] as number, depth: value["depth"] as number }
      : null;
  const rotation = (value: unknown): Vec3 => {
    const v = vec(value);
    if (!v || [v.x, v.y, v.z].some((n) => Math.abs(n) > 360)) {
      if (value !== undefined) repaired.add("invalid rotation reset");
      return { x: 0, y: 0, z: 0 };
    }
    return v;
  };
  const unit = (value: unknown, fallback: number) => {
    if (!finite(value)) return fallback;
    const clamped = Math.min(1, Math.max(0, value));
    if (clamped !== value) repaired.add("material factor clamped");
    return clamped;
  };
  const material = (value: unknown): MaterialSpec | null => {
    if (!isRecord(value) || !MATERIAL_KINDS.includes(value["kind"] as MaterialSpec["kind"])) return null;
    const color = typeof value["color"] === "string" && COLOR.test(value["color"]) ? value["color"] : null;
    if (!color) return null;
    return { kind: value["kind"] as MaterialSpec["kind"], color: color.toLowerCase(), metalness: unit(value["metalness"], 0), roughness: unit(value["roughness"], 0.6) };
  };
  const measured = (value: unknown, path: string): Measured => {
    if (!isRecord(value)) return { valueMm: null, evidence: { status: "UNKNOWN", sourceIndex: null } };
    const mm = finite(value["valueMm"]) && value["valueMm"] > 0 && value["valueMm"] <= MAX_COORD ? value["valueMm"] : null;
    const ev = evidence(value["evidence"], path);
    return { valueMm: mm, evidence: mm === null ? { status: "UNKNOWN", sourceIndex: null } : ev };
  };

  // Identity: the extracted model must be the one requested.
  const identityRaw = raw["identity"];
  if (!isRecord(identityRaw)) return fail("missing identity");
  const aliases = (Array.isArray(identityRaw["aliases"]) ? identityRaw["aliases"] : [])
    .map((alias) => text(alias, 80))
    .filter((alias) => alias && !hasLink(alias))
    .slice(0, 6);
  const identity: EngineeringModel["identity"] = {
    canonicalName: ctx.canonicalName,
    manufacturer: ctx.manufacturer,
    modelNumber: ctx.modelNumber,
    packageType: text(identityRaw["packageType"], 60) || null,
    revision: text(identityRaw["revision"], 40) || null,
    aliases,
  };

  const dimsRaw = raw["dimensions"];
  if (!isRecord(dimsRaw)) return fail("missing dimensions");
  const dimensions: EngineeringModel["dimensions"] = {
    width: measured(dimsRaw["width"], "dimensions.width"),
    height: measured(dimsRaw["height"], "dimensions.height"),
    depth: measured(dimsRaw["depth"], "dimensions.depth"),
    pcbThickness: dimsRaw["pcbThickness"] == null ? null : measured(dimsRaw["pcbThickness"], "dimensions.pcbThickness"),
    toleranceMm: finite(dimsRaw["toleranceMm"]) && dimsRaw["toleranceMm"] > 0 && dimsRaw["toleranceMm"] < 50 ? dimsRaw["toleranceMm"] : null,
  };
  if ([dimensions.width, dimensions.height, dimensions.depth].some((m) => m.valueMm === null))
    return fail("overall dimensions are required");

  const ids = new Set<string>();
  const uniqueId = (value: unknown, fallback: string) => {
    let id = typeof value === "string" && ID.test(value) ? value : fallback;
    if (id !== value) repaired.add("element id normalized");
    while (ids.has(id)) id = `${id}_`;
    ids.add(id);
    return id;
  };

  if (!Array.isArray(raw["bodies"]) || raw["bodies"].length < 1 || raw["bodies"].length > 24) return fail("1-24 bodies are required");
  const bodies: BodyPart[] = [];
  for (const [index, body] of raw["bodies"].entries()) {
    if (!isRecord(body)) return fail("invalid body");
    const sizeMm = size(body["sizeMm"]);
    const positionMm = vec(body["positionMm"]);
    const mat = material(body["material"]);
    if (!sizeMm || !positionMm || !mat || !BODY_SHAPES.includes(body["shape"] as BodyPart["shape"])) return fail(`invalid body ${index}`);
    const shape = body["shape"] as BodyPart["shape"];
    const outline = (Array.isArray(body["outlineMm"]) ? body["outlineMm"] : []).flatMap((point) =>
      isRecord(point) && finite(point["x"]) && finite(point["z"]) && Math.abs(point["x"]) <= MAX_COORD && Math.abs(point["z"]) <= MAX_COORD
        ? [{ x: point["x"], z: point["z"] }]
        : [],
    ).slice(0, 32);
    if (shape === "extrusion" && outline.length < 3) return fail(`extrusion body ${index} needs an outline`);
    const cutouts = (Array.isArray(body["cutouts"]) ? body["cutouts"] : []).flatMap((cutout): Cutout[] => {
      if (!isRecord(cutout) || !CUTOUT_KINDS.includes(cutout["kind"] as Cutout["kind"])) return [];
      const p = vec(cutout["positionMm"]), s = size(cutout["sizeMm"]);
      if (!p || !s) {
        repaired.add("invalid cutout removed");
        return [];
      }
      return [{ kind: cutout["kind"] as Cutout["kind"], shape: cutout["shape"] === "cylinder" ? "cylinder" : "box", positionMm: p, sizeMm: s }];
    }).slice(0, 16);
    const radius = finite(body["cornerRadiusMm"]) && body["cornerRadiusMm"] >= 0 ? Math.min(body["cornerRadiusMm"], Math.min(sizeMm.width, sizeMm.depth) / 2) : 0;
    bodies.push({
      id: uniqueId(body["id"], `body_${index}`),
      role: BODY_ROLES.includes(body["role"] as BodyPart["role"]) ? (body["role"] as BodyPart["role"]) : "other",
      shape,
      axis: body["axis"] === "x" || body["axis"] === "z" ? body["axis"] : "y",
      sizeMm,
      cornerRadiusMm: radius,
      outlineMm: shape === "extrusion" ? outline : [],
      positionMm,
      rotationDeg: rotation(body["rotationDeg"]),
      material: mat,
      cutouts,
      evidence: evidence(body["evidence"], `bodies.${index}`),
    });
  }

  const features: Feature[] = [];
  for (const [index, feature] of (Array.isArray(raw["features"]) ? raw["features"] : []).slice(0, 80).entries()) {
    if (!isRecord(feature)) {
      repaired.add("invalid feature removed");
      continue;
    }
    const sizeMm = size(feature["sizeMm"], 0.01), positionMm = vec(feature["positionMm"]), mat = material(feature["material"]);
    if (!sizeMm || !positionMm || !mat) {
      repaired.add("invalid feature removed");
      continue;
    }
    if ((feature["shape"] === "ring" && !(finite(feature["innerDiameterMm"]) && feature["innerDiameterMm"] > 0 && feature["innerDiameterMm"] < Math.min(sizeMm.width, sizeMm.depth))) ||
        (feature["shape"] === "cone" && !(finite(feature["topDiameterMm"]) && feature["topDiameterMm"] >= 0 && feature["topDiameterMm"] <= sizeMm.width * 2))) {
      repaired.add("feature missing shape dimensions removed");
      continue;
    }
    const kind = FEATURE_KINDS.includes(feature["kind"] as FeatureKind) ? feature["kind"] as FeatureKind : "other";
    if (kind === "other" && feature["kind"] !== "other") repaired.add("unknown feature preserved as a geometric primitive");
    const arrayRaw = feature["array"];
    const array = isRecord(arrayRaw) && Number.isInteger(arrayRaw["rows"]) && Number.isInteger(arrayRaw["columns"]) && finite(arrayRaw["pitchMm"]) &&
      (arrayRaw["rows"] as number) >= 1 && (arrayRaw["rows"] as number) <= 8 && (arrayRaw["columns"] as number) >= 1 && (arrayRaw["columns"] as number) <= 64 &&
      (arrayRaw["pitchMm"] > 0 || (feature["kind"] === "fan-blade" && arrayRaw["pitchMm"] === 0)) && arrayRaw["pitchMm"] <= 20
      ? { rows: arrayRaw["rows"] as number, columns: arrayRaw["columns"] as number, pitchMm: arrayRaw["pitchMm"] as number }
      : null;
    const label = text(feature["label"], 60);
    const pathRaw = feature["pathMm"];
    const path = Array.isArray(pathRaw) && pathRaw.length >= 2 && pathRaw.length <= 32 ? pathRaw.map(vec) : [];
    const repeatRaw = feature["repeat"];
    const step = isRecord(repeatRaw) ? vec(repeatRaw["stepMm"]) : null;
    const repeat = isRecord(repeatRaw) && Number.isInteger(repeatRaw["count"]) && (repeatRaw["count"] as number) >= 2 && (repeatRaw["count"] as number) <= 64 && step ? { count: repeatRaw["count"] as number, stepMm: step } : undefined;
    features.push({
      id: uniqueId(feature["id"], `feature_${index}`),
      kind,
      shape: feature["shape"] === "cylinder" || feature["shape"] === "rounded-box" || feature["shape"] === "ring" || feature["shape"] === "cone" ? feature["shape"] : "box",
      sizeMm,
      positionMm,
      rotationDeg: rotation(feature["rotationDeg"]),
      material: mat,
      label: label && !hasLink(label) ? label : null,
      array,
      ...(path.length >= 2 && path.every((point) => point !== null) ? { pathMm: path as Vec3[] } : {}),
      ...(repeat ? { repeat } : {}),
      ...(finite(feature["innerDiameterMm"]) && feature["innerDiameterMm"] > 0 && feature["innerDiameterMm"] < Math.min(sizeMm.width, sizeMm.depth) ? { innerDiameterMm: feature["innerDiameterMm"] } : {}),
      ...(finite(feature["topDiameterMm"]) && feature["topDiameterMm"] >= 0 && feature["topDiameterMm"] <= sizeMm.width * 2 ? { topDiameterMm: feature["topDiameterMm"] } : {}),
      evidence: evidence(feature["evidence"], `features.${index}`),
    });
  }
  const featureIds = new Set(features.map((feature) => feature.id));

  const markings: Marking[] = [];
  for (const [index, marking] of (Array.isArray(raw["markings"]) ? raw["markings"] : []).slice(0, 12).entries()) {
    if (!isRecord(marking)) continue;
    const value = text(marking["text"], 60), positionMm = vec(marking["positionMm"]);
    if (!value || hasLink(value) || !positionMm || !SURFACES.includes(marking["surface"] as Marking["surface"])) {
      repaired.add("invalid marking removed");
      continue;
    }
    markings.push({
      text: value,
      surface: marking["surface"] as Marking["surface"],
      positionMm,
      heightMm: finite(marking["heightMm"]) && marking["heightMm"] > 0 && marking["heightMm"] <= 50 ? marking["heightMm"] : 1,
      color: typeof marking["color"] === "string" && COLOR.test(marking["color"]) ? marking["color"].toLowerCase() : "#ffffff",
      evidence: evidence(marking["evidence"], `markings.${index}`),
    });
  }

  if (!Array.isArray(raw["terminals"]) || raw["terminals"].length > 64) return fail("invalid terminals");
  const terminals: Terminal[] = [];
  const names = new Set<string>(), numbers = new Set<number>();
  for (const [index, terminal] of raw["terminals"].entries()) {
    if (!isRecord(terminal)) return fail(`invalid terminal ${index}`);
    const name = text(terminal["name"], 24);
    const positionMm = vec(terminal["positionMm"]);
    if (!name || !positionMm || !TERMINAL_TYPES.includes(terminal["terminalType"] as Terminal["terminalType"])) return fail(`invalid terminal ${index}`);
    const unique = name.normalize("NFKC").toLowerCase();
    if (names.has(unique)) return fail("terminal names must be unique");
    names.add(unique);
    const geometryEvidence = evidence(terminal["geometryEvidence"], `terminals.${index}.geometry`);
    const electricalEvidence = evidence(terminal["electricalEvidence"], `terminals.${index}.electrical`);
    // Electrical data is a safety claim: keep it only when a document states it.
    const documented = electricalEvidence.status === "DOCUMENTED";
    const kindRaw = typeof terminal["kind"] === "string" ? terminal["kind"].trim().toLowerCase() : null;
    let kind = kindRaw && PIN_KINDS.includes(kindRaw as PinKind) ? (kindRaw as PinKind) : null;
    let fn = text(terminal["function"], 160) || null;
    if (fn && hasLink(fn)) fn = null;
    let number = Number.isInteger(terminal["number"]) && (terminal["number"] as number) >= 1 && (terminal["number"] as number) <= 1000 ? (terminal["number"] as number) : null;
    const volt = (value: unknown) => (finite(value) && value >= 0 && value <= 60 ? value : null);
    let voltage: Terminal["voltage"] = volt(terminal["voltageNominal"]) !== null || volt(terminal["voltageMax"]) !== null
      ? { nominal: volt(terminal["voltageNominal"]), max: volt(terminal["voltageMax"]) }
      : null;
    let direction: Terminal["direction"] = ["in", "out", "io"].includes(terminal["direction"] as string) ? (terminal["direction"] as Terminal["direction"]) : null;
    // A physical pin number is documented either by geometry (a drawing) or by the
    // pin-function table that documents the terminal's electrical role (number and name
    // are stated together there). Without either, it is removed.
    if (number !== null && geometryEvidence.status !== "DOCUMENTED" && geometryEvidence.status !== "DERIVED" && !documented) {
      number = null;
      repaired.add("undocumented terminal number removed");
    }
    if (!documented && (kind || fn || voltage || direction)) {
      repaired.add("undocumented terminal electrical data removed");
      kind = null;
      fn = null;
      voltage = null;
      direction = null;
    }
    if (number !== null) {
      if (numbers.has(number)) return fail("terminal numbers must be unique");
      numbers.add(number);
    }
    const featureId = typeof terminal["featureId"] === "string" && featureIds.has(terminal["featureId"]) ? terminal["featureId"] : null;
    terminals.push({
      id: uniqueId(terminal["id"], `t_${index}`),
      name,
      number,
      kind,
      direction,
      function: fn,
      voltage,
      terminalType: terminal["terminalType"] as Terminal["terminalType"],
      positionMm,
      exit: EXITS.includes(terminal["exit"] as Terminal["exit"]) ? (terminal["exit"] as Terminal["exit"]) : "+y",
      pitchMm: finite(terminal["pitchMm"]) && terminal["pitchMm"] > 0 && terminal["pitchMm"] <= 50 ? terminal["pitchMm"] : null,
      featureId,
      geometryEvidence,
      electricalEvidence,
      wireable: documented && kind !== null && geometryEvidence.status !== "UNKNOWN",
    });
  }
  // A power terminal is only offered for wiring when a ground terminal is too.
  if (terminals.some((t) => t.wireable && t.kind === "power") && !terminals.some((t) => t.wireable && t.kind === "ground")) {
    repaired.add("power terminals without a documented ground are not wireable");
    for (const terminal of terminals) if (terminal.kind === "power") terminal.wireable = false;
  }

  const electricalRaw = isRecord(raw["electrical"]) ? raw["electrical"] : {};
  const ov = electricalRaw["operatingVoltage"];
  let operatingVoltage: ElectricalSpec["operatingVoltage"] = null;
  if (isRecord(ov) && finite(ov["min"]) && finite(ov["max"]) && ov["min"] >= 0 && ov["max"] <= 1000 && ov["min"] <= ov["max"]) {
    const ev = evidence(ov["evidence"], "electrical.operatingVoltage");
    if (ev.status === "DOCUMENTED" || ev.status === "DERIVED") operatingVoltage = { min: ov["min"], max: ov["max"], evidence: ev };
    else repaired.add("undocumented operating voltage removed");
  }
  const ratings = (Array.isArray(electricalRaw["ratings"]) ? electricalRaw["ratings"] : []).flatMap((rating, index) => {
    if (!isRecord(rating)) return [];
    const label = text(rating["label"], 60), value = text(rating["value"], 120);
    const ev = evidence(rating["evidence"], `electrical.ratings.${index}`);
    if (!label || !value || hasLink(label) || hasLink(value)) return [];
    if (ev.status !== "DOCUMENTED" && ev.status !== "DERIVED") {
      repaired.add("undocumented electrical rating removed");
      return [];
    }
    return [{ label, value, evidence: ev }];
  }).slice(0, 16);
  const interfaces = (Array.isArray(electricalRaw["interfaces"]) ? electricalRaw["interfaces"] : [])
    .map((value) => text(value, 30))
    .filter((value) => value && !hasLink(value))
    .slice(0, 8);

  const improvements = (Array.isArray(raw["improvements"]) ? raw["improvements"] : [])
    .map((value) => text(value, 120))
    .filter((value) => value && !hasLink(value))
    .slice(0, 6);
  const model = {
    contract: GEOMETRY_CONTRACT_VERSION as typeof GEOMETRY_CONTRACT_VERSION,
    units: "mm" as const,
    coordinateSystem: "origin-bottom-centre;x-width-right;y-up;z-front" as const,
    identity,
    dimensions,
    bodies,
    features,
    markings,
    terminals,
    electrical: { operatingVoltage, ratings, interfaces },
    sources: ctx.sources,
  };
  return {
    value: { ...model, quality: engineeringQuality(model, improvements) },
    repaired: [...repaired],
    rejected,
  };
}

/** Number of terminals a package designation implies (DIP, SOIC, TSSOP, QFP, QFN), or null. */
export function packagePinCount(packageType: string | null) {
  const label = packageType ?? "";
  const count = /\b(?:p?dip|soic|sop|tssop|qfp|qfn)[-\s]?(\d{1,3})\b/i.exec(label)?.[1] ?? /\b(\d{1,3})[-\s]?(?:p?dip|soic|sop|tssop|qfp|qfn)\b/i.exec(label)?.[1];
  return count ? Number(count) : null;
}

/**
 * Quality computed by the backend from the model itself (never trusted from Gemini).
 * Visual accuracy and electrical completeness are separate statuses; `wiringReady`
 * requires every expected terminal with a factual (documented or derived) position.
 */
export function engineeringQuality(
  model: Omit<EngineeringModel, "quality" | "asset"> & { asset?: { fidelity: string } | undefined },
  improvements: string[] = [],
  physicalType?: string,
): EngineeringModel["quality"] {
  const { dimensions, bodies, terminals, identity, sources } = model;
  const { operatingVoltage, ratings } = model.electrical;
  const factual = (ev: EvidenceRef) => ev.status === "DOCUMENTED" || ev.status === "DERIVED";
  const mainDims = [dimensions.width, dimensions.height, dimensions.depth];
  const expectedPins = packagePinCount(identity.packageType);
  const incompletePackage = expectedPins !== null && terminals.length !== expectedPins;
  // Overall dimensions alone cannot establish the shape of a complex component.
  // Apply these checks only when the identity unambiguously names the family; a
  // matched asset has its own validation and must not be downgraded here.
  const name = identity.canonicalName.toLowerCase();
  const fan = physicalType === "fan" || /\b(?:axial\s+)?fan\b/.test(name);
  const motor = physicalType === "motor" || /\b(?:dc\s+)?motor\b/.test(name);
  const module = /\b(?:sensor|relay|converter)\s+module\b/.test(name);
  const hasOpening = bodies.some((body) => body.cutouts.some((cutout) =>
    cutout.kind === "opening" || cutout.kind === "cavity" || cutout.kind === "hole"));
  const missingStructure = !model.asset && (
    (fan && (!hasOpening || !model.features.some((feature) => feature.kind === "fan-blade"))) ||
    (motor && !model.features.some((feature) => feature.kind === "motor-shaft") && !bodies.some((body) => body.role === "shaft")) ||
    (module && bodies.length === 1 && model.features.length === 0)
  );
  const detailedGeometryDocumented = !!model.asset ||
    (bodies.every((body) => factual(body.evidence)) && model.features.every((feature) => factual(feature.evidence)));
  const geometry = mainDims.every((m) => factual(m.evidence)) && detailedGeometryDocumented && !incompletePackage && !missingStructure ? "DOCUMENTED" : mainDims.some((m) => factual(m.evidence)) ? "PARTIAL" : "APPROXIMATE";
  const wireable = terminals.filter((t) => t.wireable).length;
  const electrical = wireable && wireable === terminals.length && operatingVoltage && !incompletePackage ? "DOCUMENTED" : wireable || operatingVoltage || ratings.length ? "PARTIAL" : "UNKNOWN";
  const missingInformation: string[] = [];
  if (!mainDims.every((dimension) => factual(dimension.evidence))) missingInformation.push("Some overall dimensions are estimated, not documented.");
  if (!model.asset && !bodies.every((b) => factual(b.evidence))) missingInformation.push("Parts of the body shape are approximate visual geometry.");
  if (!model.asset && model.features.some((feature) => !factual(feature.evidence))) missingInformation.push("Some visual subcomponents are estimated rather than documented.");
  if (missingStructure) missingInformation.push("Essential family-specific structural geometry is missing; the visual model is incomplete.");
  if (terminals.some((t) => !t.wireable)) missingInformation.push("Some terminals have no documented electrical function and are not offered for wiring.");
  if (!terminals.length) missingInformation.push("No terminals could be identified from the evidence.");
  if (incompletePackage) missingInformation.push(`Package indicates ${expectedPins} terminals, but ${terminals.length} were extracted; verify the package and pinout.`);
  if (!operatingVoltage) missingInformation.push("The operating voltage is not documented in the retrieved sources.");
  if (!sources.some((s) => s.kind === "image")) missingInformation.push("No real product image was available; colours and surface details are approximate.");
  const placed = terminals.length > 0 && terminals.every((t) => factual(t.geometryEvidence));
  return {
    geometry,
    electrical,
    visual: model.asset ? (model.asset.fidelity === "manufacturer-exact" ? "EXACT_ASSET" : "PACKAGE_ASSET") : "PROCEDURAL",
    wiringReady: placed && !incompletePackage && wireable > 0 && wireable === terminals.length,
    missingInformation,
    improvements,
  };
}
