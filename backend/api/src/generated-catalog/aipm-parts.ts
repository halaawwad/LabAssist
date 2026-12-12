// Adapted from AI-Project-Mentor src/lib/lab/customParts.ts and catalog.ts.
export type PinKind =
  | "power"
  | "ground"
  | "digital"
  | "analog"
  | "pwm"
  | "sda"
  | "scl"
  | "tx"
  | "rx"
  | "spi"
  | "motor"
  | "passive";
export interface PinDef {
  name: string;
  kind: PinKind;
  dir: "in" | "out" | "io";
  voltage?: number | undefined;
  maxCurrent?: number | undefined;
  physicalNumber?: number;
  label?: string;
  functions?: string;
  headerSide?: "left" | "right";
  headerRow?: number;
  internalNet?: string;
  position?: [number, number, number];
}
export const CATEGORIES = [
  "Microcontrollers",
  "Sensors",
  "Actuators",
  "Displays & LEDs",
  "Passive & Input",
  "Motor Drivers",
  "Wireless",
] as const;
export type Category = (typeof CATEGORIES)[number];
/**
 * Scene scale of the Hardware Lab: 1 scene unit = 20 mm, the scale of the built-in lab
 * models (breadboard pitch 2.54 mm = 0.125 units). Millimetres stay authoritative in
 * the stored specification and engineering contract; definitions record the scale they
 * were written with in `geometryScale`, so clients never scale twice. Definitions
 * stored before this field existed used 10 mm per unit.
 */
export const MM_PER_SCENE_UNIT = 20;
export interface PartDef {
  id: string;
  name: string;
  category: Category;
  /** Scene units (MM_PER_SCENE_UNIT): width along X, depth along Z, height along Y. */
  w: number;
  d: number;
  h: number;
  geometryScale?: { mmPerSceneUnit: number };
  color: string;
  vMax: number;
  draw: number;
  logic?: number;
  pins: PinDef[];
}

export type PhysicalType = "pcb" | "sensor" | "cable" | "tube" | "fan" | "pump" | "motor" | "led" | "resistor" | "capacitor" | "battery" | "display" | "connector" | "switch" | "breadboard" | "generic";
export interface PhysicalSpec {
  modelType: PhysicalType;
  packageType?: "dip" | "smd" | "through-hole" | "wire-lead" | "axial" | "radial" | "module" | "unknown";
  shape: "box" | "cylinder" | "flexible";
  dimensionsMm: { width: number; depth: number; height: number };
  color: string;
  material: "plastic" | "metal" | "mixed" | "unknown";
  connectors: { type: string; location: string }[];
  features: string[];
  elements?: { kind:"chip"|"screen"|"header"|"mounting-hole"|"probe"; xMm:number; yMm:number; zMm:number; widthMm:number; heightMm:number; depthMm:number; color:string; rotationDeg:number }[];
}
export interface CustomPartSpec {
  physical?: PhysicalSpec;
  category: Category;
  boardSizeMm: { width: number; depth: number };
  operatingVoltage: { min: number; max: number } | null;
  pins: { name: string; kind: PinKind; logicVoltage: number | null; direction?: "in" | "out" | "io" | null; physicalNumber?: number | null; function?: string | null; positionMm?: { x: number; y: number; z: number } | null }[];
}

export interface SavedCustomPart {
  id: string;
  name: string;
  spec: CustomPartSpec;
}

export interface PartSpecCheck {
  spec: CustomPartSpec | null;
  repaired: string[];
  rejected: string[];
}

const PIN_KINDS: PinKind[] = [
  "power",
  "ground",
  "digital",
  "analog",
  "pwm",
  "sda",
  "scl",
  "tx",
  "rx",
  "spi",
  "motor",
  "passive",
];
const SIGNAL_KINDS = new Set<PinKind>([
  "digital",
  "analog",
  "pwm",
  "sda",
  "scl",
  "tx",
  "rx",
  "spi",
]);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const hasOnlyKeys = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => key in value);
const cleanName = (name: string) =>
  name
    .replace(/[\u0000-\u001f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const validNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const clampNear = (value: number, min: number, max: number) =>
  value < min && value >= min - 0.5 ? min : value > max && value <= max + 0.5 ? max : value;

/** Strictly checks a Gemini part spec; only whitespace, casing, and near-boundary sizes are repaired. */
export function validateCustomPartSpec(raw: unknown): PartSpecCheck {
  const repaired: string[] = [];
  const rejected: string[] = [];
  const reject = (reason: string): PartSpecCheck => ({
    spec: null,
    repaired,
    rejected: [...rejected, reason],
  });
  if (!isRecord(raw) || Object.keys(raw).some(key => !["category", "boardSizeMm", "operatingVoltage", "pins", "physical"].includes(key)))
    return reject("missing or unexpected spec fields");
  let physical: PhysicalSpec | undefined;
  if (raw["physical"] != null) {
    const value = raw["physical"];
    const types: PhysicalType[] = ["pcb", "sensor", "cable", "tube", "fan", "pump", "motor", "led", "resistor", "capacitor", "battery", "display", "connector", "switch", "breadboard", "generic"];
    if (!isRecord(value) || (!["modelType", "shape", "dimensionsMm", "color", "material", "connectors", "features"].every(k => k in value) || Object.keys(value).some(k => !["modelType", "packageType", "shape", "dimensionsMm", "color", "material", "connectors", "features", "elements"].includes(k))) || !types.includes(value["modelType"] as PhysicalType) || (value["packageType"] != null && !["dip", "smd", "through-hole", "wire-lead", "axial", "radial", "module", "unknown"].includes(value["packageType"] as string)) || !["box", "cylinder", "flexible"].includes(value["shape"] as string) || !["plastic", "metal", "mixed", "unknown"].includes(value["material"] as string) || typeof value["color"] !== "string" || !/^#[0-9a-f]{6}$/i.test(value["color"])) return reject("invalid physical model");
    const dimensions = value["dimensionsMm"];
    if (!isRecord(dimensions) || !hasOnlyKeys(dimensions, ["width", "depth", "height"]) || ![dimensions["width"], dimensions["depth"], dimensions["height"]].every(n => validNumber(n) && n >= 0.5 && n <= 1000)) return reject("invalid physical dimensions");
    if (!Array.isArray(value["connectors"]) || value["connectors"].length > 40 || !value["connectors"].every(c => isRecord(c) && hasOnlyKeys(c, ["type", "location"]) && typeof c["type"] === "string" && c["type"].length <= 40 && typeof c["location"] === "string" && c["location"].length <= 80)) return reject("invalid connectors");
    if (!Array.isArray(value["features"]) || value["features"].length > 20 || !value["features"].every(f => typeof f === "string" && f.length <= 100)) return reject("invalid physical features");
    if (value["elements"] != null && (!Array.isArray(value["elements"]) || value["elements"].length > 24 || !value["elements"].every((e:unknown) => isRecord(e) && hasOnlyKeys(e,["kind","xMm","yMm","zMm","widthMm","heightMm","depthMm","color","rotationDeg"]) && ["chip","screen","header","mounting-hole","probe"].includes(e["kind"] as string) && [e["xMm"],e["yMm"],e["zMm"]].every(n => validNumber(n) && Math.abs(n) <= 1000) && [e["widthMm"],e["heightMm"],e["depthMm"]].every(n => validNumber(n) && n >= 0.1 && n <= 1000) && validNumber(e["rotationDeg"]) && Math.abs(e["rotationDeg"]) <= 360 && typeof e["color"] === "string" && /^#[0-9a-f]{6}$/i.test(e["color"])))) return reject("invalid visual elements");
    physical = value as unknown as PhysicalSpec;
  }

  if (typeof raw["category"] !== "string") return reject("unknown category");
  const categoryText = raw["category"].trim();
  const category = CATEGORIES.find((candidate) => candidate === categoryText);
  if (!category) return reject("unknown category");
  if (categoryText !== raw["category"]) repaired.push("category whitespace");

  const board = physical ? { width: physical.dimensionsMm.width, depth: physical.dimensionsMm.depth } : raw["boardSizeMm"];
  if (
    !isRecord(board) ||
    !hasOnlyKeys(board, ["width", "depth"]) ||
    !validNumber(board["width"]) ||
    !validNumber(board["depth"])
  )
    return reject("invalid board dimensions");
  const boardLimit = !physical || physical.modelType === "pcb";
  let width = boardLimit ? clampNear(board["width"], 10, 120) : board["width"];
  let depth = boardLimit ? clampNear(board["depth"], 10, 120) : board["depth"];
  if (boardLimit && (width < 10 || width > 120 || depth < 10 || depth > 120))
    return reject("board dimensions must be 10–120 mm");
  if (width !== board["width"] || depth !== board["depth"]) repaired.push("board size limit");

  const voltage = raw["operatingVoltage"];
  if (
    voltage !== null && (!isRecord(voltage) ||
    !hasOnlyKeys(voltage, ["min", "max"]) ||
    !validNumber(voltage["min"]) ||
    !validNumber(voltage["max"]) ||
    voltage["min"] < 0.1 ||
    voltage["max"] > 60 ||
    voltage["min"] > voltage["max"])
  )
    return reject("operating voltage must be an ordered range from 0.1–60 V");

  const rawPins = raw["pins"];
  if (!Array.isArray(rawPins) || (!physical && rawPins.length < 1) || rawPins.length > 40)
    return reject("pin count must be 1–40");
  const pins: CustomPartSpec["pins"] = [];
  const names = new Set<string>();
  const physicalNumbers = new Set<number>();
  for (const rawPin of rawPins) {
    if (
      !isRecord(rawPin) ||
      !["name", "kind"].every((key) => key in rawPin) ||
      Object.keys(rawPin).some((key) => !["name", "kind", "logicVoltage", "positionMm", "direction", "physicalNumber", "function"].includes(key))
    )
      return reject("invalid pin fields");
    if (typeof rawPin["name"] !== "string" || typeof rawPin["kind"] !== "string")
      return reject("pin name or kind is missing");
    const name = cleanName(rawPin["name"]);
    if (name.length < 1 || name.length > 24) return reject("pin names must be 1–24 characters");
    if (name !== rawPin["name"]) repaired.push("pin name whitespace");
    const uniqueName = name.normalize("NFKC").toLowerCase();
    if (names.has(uniqueName)) return reject("pin names must be unique");
    names.add(uniqueName);

    const kindText = rawPin["kind"].trim().toLowerCase();
    if (!PIN_KINDS.includes(kindText as PinKind)) return reject("unknown pin kind");
    const kind = kindText as PinKind;
    if (kindText !== rawPin["kind"]) repaired.push("pin kind casing");

    let logicVoltage: number | null;
    if (rawPin["logicVoltage"] === undefined && !SIGNAL_KINDS.has(kind)) {
      logicVoltage = null;
      repaired.push("non-signal logic voltage");
    } else if (rawPin["logicVoltage"] === null) {
      logicVoltage = null;
    } else if (validNumber(rawPin["logicVoltage"]) && SIGNAL_KINDS.has(kind)) {
      logicVoltage = rawPin["logicVoltage"];
      if (logicVoltage < 0.1 || logicVoltage > 5.5)
        return reject("signal logic voltage must be 0.1–5.5 V");
    } else {
      return reject("signal pins need a logic voltage; other pins use null");
    }
    const position = rawPin["positionMm"];
    if (position != null && (!physical || !isRecord(position) || !hasOnlyKeys(position, ["x", "y", "z"]) || ![position["x"], position["y"], position["z"]].every(n => validNumber(n) && Math.abs(n) <= 1000))) return reject("invalid pin position");
    const direction = rawPin["direction"], number = rawPin["physicalNumber"], fn = rawPin["function"];
    if (direction != null && !["in","out","io"].includes(direction as string)) return reject("invalid pin direction");
    if (number != null && (!validNumber(number) || !Number.isInteger(number) || number < 1 || number > 1000)) return reject("invalid physical pin number");
    if (typeof number === "number") { if (physicalNumbers.has(number)) return reject("physical pin numbers must be unique"); physicalNumbers.add(number); }
    if (fn != null && (typeof fn !== "string" || fn.length > 160 || /https?:\/\/|www\./i.test(fn))) return reject("invalid pin function");
    pins.push({ name, kind, logicVoltage, ...(position ? { positionMm: position as {x:number;y:number;z:number} } : {}), ...(direction ? {direction:direction as "in"|"out"|"io"} : {}), ...(number ? {physicalNumber:number as number} : {}), ...(fn ? {function:fn as string} : {}) });
  }
  if (pins.some((pin) => pin.kind === "power") && !pins.some((pin) => pin.kind === "ground"))
    return reject("powered parts need at least one ground pin");

  const rowPins = pins.length > 8 ? Math.ceil(pins.length / 2) : pins.length;
  const requiredWidth = Math.max(10, rowPins * 2.54 + 5);
  if (boardLimit && requiredWidth > 120) return reject("pin count cannot fit the maximum board width");
  if (boardLimit && width < requiredWidth) {
    width = Math.round(requiredWidth * 10) / 10;
    repaired.push("board width for pin spacing");
  }
  if (boardLimit && pins.length > 8 && depth < 20) {
    depth = 20;
    repaired.push("board depth for two header rows");
  }

  return {
    spec: {
      category,
      boardSizeMm: { width, depth },
      operatingVoltage: voltage === null ? null : { min: (voltage as {min:number}).min, max: (voltage as {max:number}).max },
      ...(physical ? { physical } : {}),
      pins,
    },
    repaired: [...new Set(repaired)],
    rejected,
  };
}

const categoryColors: Record<Category, string> = {
  Microcontrollers: "#147c96",
  Sensors: "#247b68",
  Actuators: "#b05b2d",
  "Displays & LEDs": "#315a96",
  "Passive & Input": "#9a762e",
  "Motor Drivers": "#8b4655",
  Wireless: "#5d4b8a",
};

export function customPartId(name: string) {
  const normalized = cleanName(name).normalize("NFKC").toLowerCase();
  const slug =
    normalized
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 32) || "part";
  let hash = 2166136261;
  for (const char of normalized) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return `custom-${slug}-${(hash >>> 0).toString(36)}`;
}

export function customPartDefinition(part: SavedCustomPart): PartDef {
  const { spec } = part;
  const dipPackage = spec.physical?.packageType === "dip" || (spec.physical?.packageType === "through-hole" && spec.physical.connectors.some(connector => /\bdip\b/i.test(connector.type)));
  const twoRows = spec.pins.length > 8;
  const rowLength = twoRows ? Math.ceil(spec.pins.length / 2) : spec.pins.length;
  const pins: PinDef[] = spec.pins.map((pin, index) => {
    const row = twoRows ? Math.floor(index / rowLength) : 0;
    const packagePosition = (() => {
      if (pin.positionMm || pin.physicalNumber == null || !dipPackage || spec.pins.length < 2 || spec.pins.length % 2 !== 0) return undefined;
      const half = spec.pins.length / 2;
      const number = pin.physicalNumber;
      if (number < 1 || number > spec.pins.length) return undefined;
      const row = number <= half ? -1 : 1;
      const slot = number <= half ? number - 1 : spec.pins.length - number;
      const unit = MM_PER_SCENE_UNIT;
      const z = ((slot - (half - 1) / 2) * 2.54) / unit;
      return [(row * (Math.max(1, spec.physical!.dimensionsMm.width / 2) + 0.635)) / unit, 2 / unit, z] as [number, number, number];
    })();
    return {
      name: pin.name,
      kind: pin.kind,
      dir: pin.direction ?? (pin.kind === "power" || pin.kind === "ground" ? "in" : "io"),
      ...(pin.kind === "ground"
        ? { voltage: 0 }
        : pin.kind === "power"
          ? {}
          : pin.logicVoltage !== null
            ? { voltage: pin.logicVoltage }
            : {}),
      ...(pin.positionMm ? { position: [pin.positionMm.x / MM_PER_SCENE_UNIT, pin.positionMm.y / MM_PER_SCENE_UNIT, pin.positionMm.z / MM_PER_SCENE_UNIT] as [number, number, number] } : packagePosition ? { position: packagePosition } : {}),
      ...(pin.physicalNumber != null ? { physicalNumber: pin.physicalNumber } : {}),
      ...(pin.function ? { functions: pin.function } : {}),
      headerSide: row === 0 ? "left" : "right",
      headerRow: row,
    };
  });
  return {
    id: part.id,
    name: part.name,
    category: spec.category,
    w: spec.boardSizeMm.width / MM_PER_SCENE_UNIT,
    d: spec.boardSizeMm.depth / MM_PER_SCENE_UNIT,
    h: (spec.physical ? spec.physical.dimensionsMm.height : 3.6) / MM_PER_SCENE_UNIT,
    geometryScale: { mmPerSceneUnit: MM_PER_SCENE_UNIT },
    color: spec.physical?.color ?? categoryColors[spec.category],
    vMax: spec.operatingVoltage?.max ?? 0,
    draw: 0,
    ...((logic => logic === undefined ? {} : { logic })(pins.find((pin) => SIGNAL_KINDS.has(pin.kind) && pin.voltage !== undefined)?.voltage)),
    pins,
  };
}
