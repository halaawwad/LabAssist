/**
 * Deterministic generated-component fixtures in the exact shape the backend stores
 * after a validated Part 1 extraction (definition + `engineering` contract v1).
 *
 * Real identities are used. Values documented in the manufacturers' datasheets are
 * marked DOCUMENTED/DERIVED; everything else is IMAGE_ESTIMATED or APPROXIMATE, as the
 * backend validator would leave it. These are test fixtures, not catalog data.
 */
import type { PartDef, PinDef } from "@/lib/lab/catalog";

type Ev = {
  status: "DOCUMENTED" | "DERIVED" | "IMAGE_ESTIMATED" | "APPROXIMATE" | "UNKNOWN";
  sourceIndex: number | null;
};
const DOC: Ev = { status: "DOCUMENTED", sourceIndex: 0 };
const DER: Ev = { status: "DERIVED", sourceIndex: 0 };
const IMG: Ev = { status: "IMAGE_ESTIMATED", sourceIndex: 1 };
const APX: Ev = { status: "APPROXIMATE", sourceIndex: null };
const UNK: Ev = { status: "UNKNOWN", sourceIndex: null };
const v = (x: number, y: number, z: number) => ({ x, y, z });
const size = (width: number, height: number, depth: number) => ({ width, height, depth });
const mat = (kind: string, color: string, metalness = 0, roughness = 0.6) => ({
  kind,
  color,
  metalness,
  roughness,
});
const zero = v(0, 0, 0);

function body(
  id: string,
  role: string,
  shape: string,
  s: ReturnType<typeof size>,
  p: ReturnType<typeof v>,
  material: ReturnType<typeof mat>,
  evidence: Ev,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    role,
    shape,
    axis: "y",
    sizeMm: s,
    cornerRadiusMm: 0,
    outlineMm: [],
    positionMm: p,
    rotationDeg: zero,
    material,
    cutouts: [],
    evidence,
    ...extra,
  };
}
function feature(
  id: string,
  kind: string,
  s: ReturnType<typeof size>,
  p: ReturnType<typeof v>,
  material: ReturnType<typeof mat>,
  evidence: Ev,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    kind,
    shape: "box",
    sizeMm: s,
    positionMm: p,
    rotationDeg: zero,
    material,
    label: null,
    array: null,
    evidence,
    ...extra,
  };
}
interface TerminalInput {
  name: string;
  kind: string | null;
  dir?: "in" | "out" | "io";
  fn?: string;
  number?: number;
  volts?: number | undefined;
  type: string;
  p: ReturnType<typeof v>;
  exit: string;
  featureId?: string;
  geometry?: Ev;
  documented?: boolean;
}
function terminal(t: TerminalInput, index: number) {
  const documented = t.documented !== false && t.kind !== null;
  return {
    id: `t${index + 1}-${t.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}`,
    name: t.name,
    number: documented ? (t.number ?? null) : null,
    kind: documented ? t.kind : null,
    direction: documented
      ? (t.dir ?? (t.kind === "power" || t.kind === "ground" ? "in" : "io"))
      : null,
    function: documented ? (t.fn ?? null) : null,
    voltage: documented && t.volts !== undefined ? { nominal: t.volts, max: null } : null,
    terminalType: t.type,
    positionMm: t.p,
    exit: t.exit,
    pitchMm: 2.54,
    featureId: t.featureId ?? null,
    geometryEvidence: t.geometry ?? DOC,
    electricalEvidence: documented ? DOC : UNK,
    wireable: documented,
  };
}
const SIGNAL = new Set(["digital", "analog", "pwm", "sda", "scl", "tx", "rx", "spi"]);
/** The pin list the backend derives from documented (wireable) terminals. */
function pinsOf(terminals: ReturnType<typeof terminal>[]): PinDef[] {
  return terminals
    .filter((t) => t.wireable)
    .map((t) => ({
      name: t.name,
      kind: t.kind as PinDef["kind"],
      dir: t.direction ?? "io",
      ...(t.kind === "ground"
        ? { voltage: 0 }
        : SIGNAL.has(t.kind!) && t.voltage?.nominal
          ? { voltage: t.voltage.nominal }
          : {}),
      ...(t.number ? { physicalNumber: t.number } : {}),
      ...(t.function ? { functions: t.function } : {}),
    }));
}
function definition(input: {
  key: string;
  name: string;
  category: PartDef["category"];
  dims: [number, number, number];
  dimsEvidence: Ev;
  modelNumber: string;
  manufacturer: string | null;
  packageType: string | null;
  vMax: number;
  modelType: string;
  color: string;
  bodies: unknown[];
  features: unknown[];
  markings: unknown[];
  terminals: TerminalInput[];
  operatingVoltage: [number, number] | null;
  geometryQuality: "DOCUMENTED" | "PARTIAL" | "APPROXIMATE";
  electricalQuality: "DOCUMENTED" | "PARTIAL" | "UNKNOWN";
  missing?: string[];
}): PartDef {
  const terminals = input.terminals.map(terminal);
  const [width, height, depth] = input.dims;
  return {
    id: `generated-${input.key}`,
    name: input.name,
    category: input.category,
    w: width / 10,
    d: depth / 10,
    h: height / 10,
    color: input.color,
    vMax: input.operatingVoltage?.[1] ?? 0,
    draw: 0,
    pins: pinsOf(terminals),
    spec: {
      physical: {
        modelType: input.modelType,
        shape: "box",
        dimensionsMm: { width, depth, height },
        color: input.color,
        material: "mixed",
        connectors: [],
        features: [],
      },
    },
    engineering: {
      contract: "labassist.component-geometry/1",
      units: "mm",
      coordinateSystem: "origin-bottom-centre;x-width-right;y-up;z-front",
      identity: {
        canonicalName: input.name,
        manufacturer: input.manufacturer,
        modelNumber: input.modelNumber,
        packageType: input.packageType,
        revision: null,
        aliases: [],
      },
      dimensions: {
        width: { valueMm: width, evidence: input.dimsEvidence },
        height: { valueMm: height, evidence: input.dimsEvidence },
        depth: { valueMm: depth, evidence: input.dimsEvidence },
        pcbThickness: null,
        toleranceMm: null,
      },
      bodies: input.bodies,
      features: input.features,
      markings: input.markings,
      terminals,
      electrical: {
        operatingVoltage: input.operatingVoltage
          ? { min: input.operatingVoltage[0], max: input.operatingVoltage[1], evidence: DOC }
          : null,
        ratings: [],
        interfaces: [],
      },
      sources: [
        {
          index: 0,
          url: "https://maker.example/datasheet.pdf",
          title: "Datasheet",
          kind: "pdf",
          tier: "manufacturer",
        },
        {
          index: 1,
          url: "https://maker.example/photo.jpg",
          title: "Product image",
          kind: "image",
          tier: "manufacturer",
        },
      ],
      quality: {
        geometry: input.geometryQuality,
        electrical: input.electricalQuality,
        missingInformation: input.missing ?? [],
        improvements: [],
      },
    },
    generation: {
      status:
        input.geometryQuality === "DOCUMENTED" && input.electricalQuality === "DOCUMENTED"
          ? "COMPLETE"
          : "PARTIAL",
      missingInformation: input.missing ?? [],
    },
  } as PartDef;
}

/** Texas Instruments NE555P: PDIP-8 (body 9.81 x 6.35 mm, 7.62 mm rows, 2.54 mm pitch). */
export const NE555P = definition({
  key: "ne555p-fixture",
  name: "Texas Instruments NE555P",
  category: "Passive & Input",
  dims: [9.81, 5.08, 8.26],
  dimsEvidence: DOC,
  modelNumber: "NE555P",
  manufacturer: "Texas Instruments",
  packageType: "PDIP-8",
  vMax: 16,
  modelType: "generic",
  color: "#1b1c1e",
  operatingVoltage: [4.5, 16],
  geometryQuality: "DOCUMENTED",
  electricalQuality: "DOCUMENTED",
  bodies: [
    body(
      "package",
      "main-body",
      "box",
      size(9.81, 3.3, 6.35),
      v(0, 2.15, 0),
      mat("plastic", "#1b1c1e", 0, 0.55),
      DOC,
    ),
  ],
  // Top-surface marks of the package: pin-1 dimple and notch on the −X end.
  features: [
    feature("top", "ic", size(9.81, 0.05, 6.35), v(0, 3.825, 0), mat("plastic", "#1b1c1e"), DOC, {
      label: null,
    }),
  ],
  markings: [
    {
      text: "NE555P",
      surface: "top",
      positionMm: v(0.8, 3.86, 0.9),
      heightMm: 1.2,
      color: "#d8dadc",
      evidence: IMG,
    },
    {
      text: "TI",
      surface: "top",
      positionMm: v(0.8, 3.86, -1.5),
      heightMm: 1,
      color: "#d8dadc",
      evidence: IMG,
    },
  ],
  terminals: [
    {
      name: "GND",
      kind: "ground",
      number: 1,
      fn: "Ground reference",
      type: "dip-lead",
      p: v(0, 0, 0),
      exit: "+z",
    },
    {
      name: "TRIG",
      kind: "digital",
      dir: "in",
      number: 2,
      fn: "Trigger input (starts timing below 1/3 VCC)",
      type: "dip-lead",
      p: v(0, 0, 0),
      exit: "+z",
    },
    {
      name: "OUT",
      kind: "digital",
      dir: "out",
      number: 3,
      fn: "Output",
      type: "dip-lead",
      p: v(0, 0, 0),
      exit: "+z",
    },
    {
      name: "RESET",
      kind: "digital",
      dir: "in",
      number: 4,
      fn: "Active-low reset",
      type: "dip-lead",
      p: v(0, 0, 0),
      exit: "+z",
    },
    {
      name: "CONT",
      kind: "analog",
      dir: "in",
      number: 5,
      fn: "Control voltage (2/3 VCC reference)",
      type: "dip-lead",
      p: v(0, 0, 0),
      exit: "-z",
    },
    {
      name: "THRES",
      kind: "analog",
      dir: "in",
      number: 6,
      fn: "Threshold input",
      type: "dip-lead",
      p: v(0, 0, 0),
      exit: "-z",
    },
    {
      name: "DISCH",
      kind: "digital",
      dir: "out",
      number: 7,
      fn: "Open-collector discharge",
      type: "dip-lead",
      p: v(0, 0, 0),
      exit: "-z",
    },
    {
      name: "VCC",
      kind: "power",
      number: 8,
      fn: "Supply voltage 4.5-16 V",
      type: "dip-lead",
      p: v(0, 0, 0),
      exit: "-z",
    },
  ],
});

/** HC-SR04 ultrasonic ranging module: 45 x 20 mm board, two 16 mm transducers, 4-pin header. */
const hcPins = ["VCC", "Trig", "Echo", "GND"];
export const HC_SR04 = definition({
  key: "hc-sr04-fixture",
  name: "HC-SR04",
  category: "Sensors",
  dims: [45, 15, 20],
  dimsEvidence: DOC,
  modelNumber: "HC-SR04",
  manufacturer: null,
  packageType: "module",
  vMax: 5,
  modelType: "pcb",
  color: "#1f5fa8",
  operatingVoltage: [5, 5],
  geometryQuality: "PARTIAL",
  electricalQuality: "DOCUMENTED",
  bodies: [
    body("pcb", "pcb", "rounded-box", size(45, 1.6, 20), v(0, 0.8, 0), mat("pcb", "#1f5fa8"), DOC, {
      cornerRadiusMm: 1,
      cutouts: [-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => ({
          kind: "hole",
          shape: "cylinder",
          positionMm: v(sx * 20.5, 0.8, sz * 8.5),
          sizeMm: size(1.6, 1.6, 1.6),
        })),
      ),
    }),
  ],
  features: [
    feature(
      "tx",
      "sensor-element",
      size(16, 12, 16),
      v(-13, 7.6, 0),
      mat("metal", "#c5c9cc", 0.85, 0.35),
      DOC,
      { shape: "cylinder" },
    ),
    feature(
      "rx",
      "sensor-element",
      size(16, 12, 16),
      v(13, 7.6, 0),
      mat("metal", "#c5c9cc", 0.85, 0.35),
      DOC,
      { shape: "cylinder" },
    ),
    feature(
      "xtal",
      "crystal",
      size(10.5, 3.5, 4.5),
      v(0, 3.35, -6),
      mat("metal", "#cfd3d6", 0.9, 0.3),
      IMG,
      { shape: "rounded-box" },
    ),
    feature(
      "header",
      "male-header",
      size(10.16, 2.5, 2.5),
      v(0, 2.85, 8.75),
      mat("plastic", "#1b1d1f"),
      DOC,
    ),
  ],
  markings: [
    {
      text: "HC-SR04",
      surface: "top",
      positionMm: v(0, 1.62, 2.5),
      heightMm: 2.2,
      color: "#f4f6f8",
      evidence: IMG,
    },
    {
      text: "T",
      surface: "top",
      positionMm: v(-13, 1.62, -9),
      heightMm: 1.5,
      color: "#f4f6f8",
      evidence: IMG,
    },
    {
      text: "R",
      surface: "top",
      positionMm: v(13, 1.62, -9),
      heightMm: 1.5,
      color: "#f4f6f8",
      evidence: IMG,
    },
  ],
  terminals: hcPins.map((name, i) => ({
    name,
    kind: ["power", "digital", "digital", "ground"][i]!,
    dir: (["in", "in", "out", "in"] as const)[i]!,
    volts: [undefined, 5, 5, undefined][i],
    fn: ["5 V supply", "10 µs trigger pulse input", "Echo pulse output", "Ground"][i]!,
    type: "header-pin",
    // Right-angle pins leave the board edge horizontally; the tip is the attachment point.
    p: v((i - 1.5) * 2.54, 2.85, 16),
    exit: "+z",
    featureId: "header",
    geometry: DER,
  })),
});

/** Arduino Nano (A000005): 45 x 18 mm board, 2 x 15 pins on 15.24 mm row spacing. */
const nanoRowFront = [
  "D13",
  "3V3",
  "AREF",
  "A0",
  "A1",
  "A2",
  "A3",
  "A4",
  "A5",
  "A6",
  "A7",
  "5V",
  "RESET",
  "GND",
  "VIN",
];
const nanoRowBack = [
  "D12",
  "D11",
  "D10",
  "D9",
  "D8",
  "D7",
  "D6",
  "D5",
  "D4",
  "D3",
  "D2",
  "GND2",
  "RESET2",
  "RX0",
  "TX1",
];
const nanoKind = (name: string): [string, "in" | "out" | "io", string] =>
  name === "5V" || name === "3V3"
    ? ["power", "out", `${name} regulated output`]
    : name === "VIN"
      ? ["power", "in", "Unregulated supply input 7-12 V"]
      : /^GND/.test(name)
        ? ["ground", "in", "Ground"]
        : /^RESET/.test(name)
          ? ["digital", "in", "Active-low reset"]
          : name === "AREF"
            ? ["analog", "in", "Analog reference"]
            : name === "RX0"
              ? ["rx", "in", "UART receive (D0)"]
              : name === "TX1"
                ? ["tx", "out", "UART transmit (D1)"]
                : /^A[45]$/.test(name)
                  ? [
                      name === "A4" ? "sda" : "scl",
                      "io",
                      `Analog input / I2C ${name === "A4" ? "SDA" : "SCL"}`,
                    ]
                  : /^A/.test(name)
                    ? ["analog", "in", "Analog input"]
                    : /^D(3|5|6|9|10|11)$/.test(name)
                      ? ["pwm", "io", "Digital I/O with PWM"]
                      : ["digital", "io", "Digital I/O"];
const NANO_PCB_BOTTOM = 8.5;
export const ARDUINO_NANO = definition({
  key: "arduino-nano-a000005-fixture",
  name: "Arduino Nano A000005",
  category: "Microcontrollers",
  dims: [45, 14.1, 18],
  dimsEvidence: DOC,
  modelNumber: "A000005",
  manufacturer: "Arduino",
  packageType: "module",
  vMax: 12,
  modelType: "pcb",
  color: "#0f6e96",
  operatingVoltage: [5, 5],
  geometryQuality: "DOCUMENTED",
  electricalQuality: "DOCUMENTED",
  bodies: [
    body(
      "pcb",
      "pcb",
      "rounded-box",
      size(45, 1.6, 18),
      v(0, NANO_PCB_BOTTOM + 0.8, 0),
      mat("pcb", "#0f6e96"),
      DOC,
      {
        cornerRadiusMm: 0.8,
        cutouts: [-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) => ({
            kind: "hole",
            shape: "cylinder",
            positionMm: v(sx * 20.95, 0, sz * 7.45),
            sizeMm: size(1.78, 1.6, 1.78),
          })),
        ),
      },
    ),
  ],
  features: [
    feature(
      "spacer-front",
      "male-header",
      size(38.1, 2.5, 2.5),
      v(1.27, NANO_PCB_BOTTOM - 1.25, 7.62),
      mat("plastic", "#1b1d1f"),
      DOC,
    ),
    feature(
      "spacer-back",
      "male-header",
      size(38.1, 2.5, 2.5),
      v(1.27, NANO_PCB_BOTTOM - 1.25, -7.62),
      mat("plastic", "#1b1d1f"),
      DOC,
    ),
    feature(
      "mcu",
      "ic",
      size(7, 1.2, 7),
      v(4, NANO_PCB_BOTTOM + 2.2, 0),
      mat("plastic", "#202224"),
      IMG,
      { rotationDeg: v(0, 45, 0), label: "ATMEGA328P" },
    ),
    feature(
      "usb",
      "usb-connector",
      size(9.2, 4, 7.7),
      v(-19.2, NANO_PCB_BOTTOM + 3.6, 0),
      mat("metal", "#b8bec4", 0.9, 0.25),
      IMG,
    ),
    feature(
      "reset",
      "button",
      size(4.5, 2.5, 3.2),
      v(-6, NANO_PCB_BOTTOM + 2.85, 0),
      mat("plastic", "#eeeeee"),
      IMG,
    ),
    feature(
      "regulator",
      "transistor",
      size(6.5, 1.8, 3.5),
      v(-12, NANO_PCB_BOTTOM + 2.5, -4),
      mat("plastic", "#1a1a1a"),
      IMG,
    ),
    feature(
      "resonator",
      "crystal",
      size(3.2, 0.9, 1.3),
      v(10, NANO_PCB_BOTTOM + 2.05, -4.5),
      mat("metal", "#c9ccd0", 0.85, 0.3),
      IMG,
    ),
    ...["L", "PWR", "TX", "RX"].map((name, i) =>
      feature(
        `led-${name}`,
        "led",
        size(1.6, 0.6, 0.8),
        v(-1 + i * 2.2, NANO_PCB_BOTTOM + 1.9, -4.5),
        mat("plastic", ["#ffb000", "#28d16c", "#ff5a36", "#ff5a36"][i]!),
        IMG,
      ),
    ),
  ],
  markings: [
    {
      text: "ARDUINO NANO",
      surface: "top",
      positionMm: v(14, NANO_PCB_BOTTOM + 1.62, 3.6),
      heightMm: 1.6,
      color: "#f0f4f6",
      evidence: IMG,
    },
  ],
  terminals: [
    ...nanoRowFront.map((name, i) => [name, i, 1] as const),
    ...nanoRowBack.map((name, i) => [name, i, -1] as const),
  ].map(([name, i, row]) => {
    const [kind, dir, fn] = nanoKind(name);
    return {
      name,
      kind,
      dir,
      fn,
      ...(kind === "power" ? {} : kind === "ground" ? {} : { volts: 5 }),
      type: "header-pin",
      // Pins point down into a breadboard; the attachment point is the soldered top end.
      p: v((i - 7) * 2.54 + 1.27, NANO_PCB_BOTTOM + 2.6, row * 7.62),
      exit: "+y",
      featureId: row === 1 ? "spacer-front" : "spacer-back",
      geometry: DER,
    };
  }),
});

/** Tower Pro SG90 micro servo: 22.2 x 11.8 x 22.7 mm case, 32.2 mm tabs, three leads. */
export const SG90 = definition({
  key: "tower-pro-sg90-fixture",
  name: "Tower Pro SG90",
  category: "Actuators",
  dims: [32.2, 31, 11.8],
  dimsEvidence: DOC,
  modelNumber: "SG90",
  manufacturer: "Tower Pro",
  packageType: null,
  vMax: 6,
  modelType: "motor",
  color: "#2f69c9",
  operatingVoltage: [4.8, 6],
  geometryQuality: "PARTIAL",
  electricalQuality: "DOCUMENTED",
  bodies: [
    body(
      "case",
      "housing",
      "rounded-box",
      size(22.2, 22.7, 11.8),
      v(0, 11.35, 0),
      mat("plastic", "#2f69c9", 0, 0.35),
      DOC,
      { cornerRadiusMm: 0.8 },
    ),
    body(
      "tabs",
      "housing",
      "box",
      size(32.2, 2.5, 11.8),
      v(0, 16.6, 0),
      mat("plastic", "#2f69c9", 0, 0.35),
      DOC,
      {
        cutouts: [-1, 1].map((sx) => ({
          kind: "hole",
          shape: "cylinder",
          positionMm: v(sx * 13.9, 0, 0),
          sizeMm: size(2, 2.5, 2),
        })),
      },
    ),
    body(
      "gear-top",
      "cap",
      "cylinder",
      size(11.8, 4.3, 11.8),
      v(5.2, 24.85, 0),
      mat("plastic", "#2f69c9", 0, 0.35),
      IMG,
    ),
  ],
  features: [
    feature(
      "shaft",
      "motor-shaft",
      size(4.8, 3, 4.8),
      v(5.2, 28.5, 0),
      mat("plastic", "#f2f2f2"),
      DOC,
      { shape: "cylinder" },
    ),
    feature("label", "label", size(14, 0.2, 8), v(-1.5, 22.75, 0), mat("plastic", "#ffffff"), IMG, {
      label: "SG90",
    }),
    feature("leads", "cable", size(15, 1.2, 3.6), v(-18.6, 3, 0), mat("plastic", "#6b4a2b"), APX),
  ],
  markings: [
    {
      text: "TowerPro",
      surface: "front",
      positionMm: v(0, 8, 5.92),
      heightMm: 2.5,
      color: "#ffffff",
      evidence: IMG,
    },
  ],
  terminals: [
    {
      name: "GND",
      kind: "ground",
      fn: "Brown lead: ground",
      type: "wire-lead",
      p: v(-36, 3, -1.2),
      exit: "-x",
      geometry: APX,
    },
    {
      name: "VCC",
      kind: "power",
      fn: "Red lead: 4.8-6 V supply",
      type: "wire-lead",
      p: v(-36, 3, 0),
      exit: "-x",
      geometry: APX,
    },
    {
      name: "PWM",
      kind: "pwm",
      dir: "in",
      volts: 5,
      fn: "Orange lead: 50 Hz PWM position signal",
      type: "wire-lead",
      p: v(-36, 3, 1.2),
      exit: "-x",
      geometry: APX,
    },
  ],
});

/** Phoenix Contact 1935161 (MKDS 1,5/2-5,08): two-position PCB screw terminal block, 5.08 mm pitch. */
export const SCREW_TERMINAL = definition({
  key: "phoenix-1935161-fixture",
  name: "Phoenix Contact 1935161",
  category: "Passive & Input",
  dims: [10.16, 10, 9],
  dimsEvidence: IMG,
  modelNumber: "1935161",
  manufacturer: "Phoenix Contact",
  packageType: "through-hole",
  vMax: 0,
  modelType: "connector",
  color: "#1d7a3a",
  operatingVoltage: null,
  geometryQuality: "PARTIAL",
  electricalQuality: "PARTIAL",
  bodies: [
    body(
      "housing",
      "main-body",
      "box",
      size(10.16, 10, 9),
      v(0, 5, 0),
      mat("plastic", "#1d7a3a", 0, 0.5),
      IMG,
    ),
  ],
  features: [
    feature(
      "block",
      "screw-terminal",
      size(10.16, 2, 9),
      v(0, 9, 0),
      mat("plastic", "#1d7a3a", 0, 0.5),
      IMG,
      { array: { rows: 1, columns: 2, pitchMm: 5.08 } },
    ),
  ],
  markings: [],
  terminals: [
    {
      name: "1",
      kind: "passive",
      number: 1,
      fn: "Clamp 1 (pass-through)",
      type: "screw-terminal",
      p: v(-2.54, 10.1, 0),
      exit: "+y",
      featureId: "block",
      geometry: DER,
    },
    {
      name: "2",
      kind: "passive",
      number: 2,
      fn: "Clamp 2 (pass-through)",
      type: "screw-terminal",
      p: v(2.54, 10.1, 0),
      exit: "+y",
      featureId: "block",
      geometry: DER,
    },
  ],
  missing: ["Some overall dimensions are estimated, not documented."],
});

/** DS18B20 waterproof probe: incomplete sources (lead colours vary by vendor). */
export const DS18B20_PROBE = definition({
  key: "ds18b20-probe-fixture",
  name: "DS18B20 waterproof probe",
  category: "Sensors",
  dims: [80, 6, 6],
  dimsEvidence: APX,
  modelNumber: "DS18B20",
  manufacturer: null,
  packageType: null,
  vMax: 0,
  modelType: "sensor",
  color: "#c0c4c8",
  operatingVoltage: null,
  geometryQuality: "APPROXIMATE",
  electricalQuality: "UNKNOWN",
  bodies: [
    body(
      "tube",
      "housing",
      "cylinder",
      size(6, 50, 6),
      v(15, 3, 0),
      mat("metal", "#c0c4c8", 0.9, 0.3),
      APX,
      { axis: "x" },
    ),
  ],
  features: [
    feature("cable", "cable", size(30, 4, 4), v(-25, 3, 0), mat("plastic", "#1c1c1c", 0, 0.7), APX),
  ],
  markings: [],
  terminals: ["Red", "Black", "Yellow"].map((colour, i) => ({
    name: `${colour} lead`,
    kind: null,
    type: "wire-lead",
    p: v(-40, 3, (i - 1) * 1.6),
    exit: "-x",
    geometry: APX,
    documented: false,
  })),
  missing: [
    "Some overall dimensions are estimated, not documented.",
    "Some terminals have no documented electrical function and are not offered for wiring.",
  ],
});

/** A generated definition stored before the engineering contract existed. */
export const LEGACY_PUMP: PartDef = {
  id: "generated-legacy-pump-fixture",
  name: "12 V water pump",
  category: "Actuators",
  w: 4.5,
  d: 3,
  h: 3,
  color: "#3b82f6",
  vMax: 12,
  draw: 0,
  pins: [
    { name: "V+", kind: "power", dir: "in" },
    { name: "GND", kind: "ground", dir: "in", voltage: 0 },
  ],
  spec: {
    physical: {
      modelType: "pump",
      shape: "cylinder",
      dimensionsMm: { width: 45, depth: 30, height: 30 },
      color: "#3b82f6",
      material: "plastic",
      connectors: [{ type: "wire lead", location: "rear" }],
      features: [],
    },
  },
};

export const ALL_ENGINEERED = [ARDUINO_NANO, HC_SR04, NE555P, SG90, SCREW_TERMINAL, DS18B20_PROBE];
