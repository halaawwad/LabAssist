import { it, expect } from "vitest";
import { solveDc } from "../../../../backend/api/src/circuit-advisory/dc-solver";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const part = (id: string, type: string, extra = {}) => ({ id, type, x: 0, z: 0, rot: 0, ...extra });
const wire = (d: ArchiveData, a: string, ap: string, b: string, bp: string) => {
  const index = (id: string, name: string) =>
    CATALOG_MAP[d.parts.find((p) => p.id === id)!.type]!.pins.findIndex((p) => p.name === name);
  d.wires.push({
    id: "w" + d.wires.length,
    from: { partId: a, pin: index(a, ap) },
    to: { partId: b, pin: index(b, bp) },
    color: "#f0c020",
    type: "power",
    gauge: 22,
  });
};
const review = (d: ArchiveData) =>
  analyzeCircuit(d, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, { virtualProfiles: true });
it.each([
  [7.2, 470, 680],
  [9, 330, 820],
  [3.3, 1200, 3900],
  [12, 2200, 4700],
])(
  "solves independently chosen parallel branches %jV %j/%j ohms without templates",
  (v, r1, r2) => {
    const x = solveDc(
      [
        { id: "r1", a: "p", b: "g", ohms: r1 },
        { id: "r2", a: "p", b: "g", ohms: r2 },
      ],
      [{ id: "s", a: "p", b: "g", volts: v }],
      "g",
    );
    expect(-x.sourceCurrents.get("s")!).toBeCloseTo(v / r1 + v / r2, 10);
  },
);
it("solves a loaded 2.7k/3.3k divider with a 6.8k load using KCL", () => {
  const lower = 1 / (1 / 3300 + 1 / 6800),
    v = (7.2 * lower) / (2700 + lower);
  const x = solveDc(
    [
      { id: "r1", a: "p", b: "m", ohms: 2700 },
      { id: "r2", a: "m", b: "g", ohms: 3300 },
      { id: "load", a: "m", b: "g", ohms: 6800 },
    ],
    [{ id: "s", a: "p", b: "g", volts: 7.2 }],
    "g",
  );
  expect(x.voltages.get("m")).toBeCloseTo(v, 10);
  expect(-x.sourceCurrents.get("s")!).toBeCloseTo((7.2 - v) / 2700, 10);
});
it.each(["esp32", "esp8266", "raspberry-pi-4"])(
  "detects source-to-GPIO overvoltage automatically on %s",
  (type) => {
    const pins = { esp32: "GPIO35", esp8266: "D2", "raspberry-pi-4": "GPIO27" };
    const d: ArchiveData = {
      parts: [part("s", "power-source", { voltage: 5 }), part("u", type)],
      wires: [],
    };
    wire(d, "s", "MINUS", "u", "GND");
    wire(d, "s", "PLUS", "u", pins[type as keyof typeof pins]);
    const f = review(d).findings.find((f) => f.code === "VOLTAGE");
    expect(f?.severity).toBe("error");
    expect(f?.wireIds).toContain("w1");
    expect(f?.actual).toBe("5 V");
    expect(review(d).findings.some((f) => f.code === "GPIO_POWER")).toBe(false);
  },
);
it("does not present a driven output voltage on input-only GPIO34", () => {
  const d: ArchiveData = {
    parts: [
      part("u", "esp32"),
      part("r", "resistor-variable", { resistance: 390 }),
      part("led", "led-red"),
    ],
    wires: [],
  };
  wire(d, "u", "GPIO34", "r", "P1");
  wire(d, "r", "P2", "led", "ANODE");
  wire(d, "led", "CATHODE", "u", "GND");
  const r = review(d);
  expect(
    r.findings.some(
      (f) =>
        f.severity === "error" &&
        (f.code === "CAPABILITY" || f.relatedConsequences?.some((x) => x.code === "CAPABILITY")),
    ),
    JSON.stringify(r.findings),
  ).toBe(true);
  expect(r.findings.some((f) => f.code === "DC_ESTIMATE" && /I=/.test(f.reason))).toBe(false);
});
it("distinguishes an ADC observing source PLUS from a GPIO powering a load", () => {
  const d: ArchiveData = {
    parts: [part("s", "power-source", { voltage: 3.3 }), part("u", "arduino-uno")],
    wires: [],
  };
  wire(d, "s", "MINUS", "u", "GND1");
  wire(d, "s", "PLUS", "u", "A0");
  expect(review(d).findings.some((f) => f.code === "GPIO_POWER")).toBe(false);
});
it("detects reverse polarity from an Arduino rail without a battery instance", () => {
  const d: ArchiveData = {
    parts: [part("u", "arduino-uno"), part("sensor", "water-level")],
    wires: [],
  };
  wire(d, "u", "5V", "sensor", "GND");
  wire(d, "u", "GND1", "sensor", "VCC");
  expect(review(d).findings.some((f) => f.code === "POLARITY" && f.severity === "error")).toBe(
    true,
  );
});
it("an explicitly closed relay contact participates in a source short; unknown contacts do not", () => {
  const d: ArchiveData = {
    parts: [part("s", "power-source", { voltage: 6 }), part("r", "relay", { enabled: true })],
    wires: [],
  };
  wire(d, "s", "PLUS", "r", "COM");
  wire(d, "s", "MINUS", "r", "NO");
  expect(review(d).findings.filter((f) => f.code === "SHORT_SOURCE")).toHaveLength(1);
  delete d.parts[1]!.enabled;
  expect(review(d).findings.some((f) => f.code === "SHORT_SOURCE")).toBe(false);
});
it("keeps nRF supply overvoltage separate from its documented 5V-tolerant digital inputs", () => {
  const d: ArchiveData = {
    parts: [
      part("u", "arduino-uno"),
      part("r", "nrf24l01"),
      part("s", "power-source", { voltage: 3.3 }),
    ],
    wires: [],
  };
  wire(d, "s", "PLUS", "r", "VCC");
  wire(d, "s", "MINUS", "r", "GND");
  wire(d, "u", "GND1", "r", "GND");
  wire(d, "u", "D11", "r", "MOSI");
  expect(review(d).findings.some((f) => f.code === "VOLTAGE")).toBe(false);
});

it("groups reversed source-to-sensor polarity as one physical fault while preserving both terminals", () => {
  const d: ArchiveData = {
    parts: [part("s", "power-source", { voltage: 5 }), part("t", "water-level")],
    wires: [],
  };
  wire(d, "s", "PLUS", "t", "GND");
  wire(d, "s", "MINUS", "t", "VCC");
  const faults = review(d).findings.filter((f) => f.code === "POLARITY");
  expect(faults).toHaveLength(1);
  expect(faults[0]!.pins).toEqual(expect.arrayContaining(["t:GND", "t:VCC"]));
});
it("infers duplicate MPU addresses from hardware AD0 straps without configured addresses", () => {
  const d: ArchiveData = {
    parts: [part("u", "esp32"), part("a", "mpu6050"), part("b", "mpu6050")],
    wires: [],
  };
  for (const id of ["a", "b"]) {
    wire(d, "u", "3V3", id, "VCC");
    wire(d, "u", "GND", id, "GND");
    wire(d, "u", "GND", id, "AD0");
    wire(d, "u", "GPIO21", id, "SDA");
    wire(d, "u", "GPIO22", id, "SCL");
  }
  expect(review(d).findings.some((f) => f.code === "I2C_ADDRESS" && f.severity === "error")).toBe(
    true,
  );
  const selector = CATALOG_MAP["mpu6050"]!.pins.findIndex((p) => p.name === "AD0");
  d.wires = d.wires.filter((w) => !(w.to.partId === "b" && w.to.pin === selector));
  wire(d, "u", "3V3", "b", "AD0");
  expect(review(d).findings.some((f) => f.code === "I2C_ADDRESS" && f.severity === "error")).toBe(
    false,
  );
});
it("does not assert an unloaded divider voltage when an unknown servo power load is attached at its internal node", () => {
  const d: ArchiveData = {
    parts: [
      part("s", "power-source", { voltage: 5 }),
      part("a", "resistor-10k", { resistance: 10000 }),
      part("b", "resistor-10k", { resistance: 10000 }),
      part("u", "arduino-uno"),
      part("servo", "sg90"),
    ],
    wires: [],
  };
  wire(d, "s", "PLUS", "a", "P1");
  wire(d, "a", "P2", "b", "P1");
  wire(d, "b", "P2", "s", "MINUS");
  wire(d, "u", "GND1", "s", "MINUS");
  wire(d, "u", "A0", "a", "P2");
  wire(d, "servo", "VCC", "a", "P2");
  wire(d, "servo", "GND", "s", "MINUS");
  const r = review(d);
  expect(r.findings.some((f) => f.code === "DC_UNSUPPORTED")).toBe(true);
  expect(
    r.findings.some((f) => f.code === "DC_ESTIMATE" && f.reason.includes("ADC measurement")),
  ).toBe(false);
});

it("does not confuse a GPIO monitoring a real load supply with GPIO-powered load delivery", () => {
  const d: ArchiveData = {
    parts: [
      part("s", "power-source", { voltage: 5 }),
      part("u", "arduino-uno"),
      part("servo", "sg90"),
    ],
    wires: [],
  };
  wire(d, "s", "PLUS", "servo", "VCC");
  wire(d, "s", "MINUS", "servo", "GND");
  wire(d, "u", "GND1", "s", "MINUS");
  wire(d, "u", "A0", "servo", "VCC");
  expect(review(d).findings.some((f) => f.code === "GPIO_POWER")).toBe(false);
});

it("does not silently apply a virtual bare-radio supply rating to an unidentified physical module", () => {
  const d: ArchiveData = {
    parts: [part("s", "power-source", { voltage: 5 }), part("radio", "nrf24l01")],
    wires: [],
  };
  wire(d, "s", "PLUS", "radio", "VCC");
  wire(d, "s", "MINUS", "radio", "GND");
  const r = analyzeCircuit(d, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {});
  expect(r.status).toBe("needs_information");
  expect(r.findings.some((f) => f.code === "VOLTAGE")).toBe(false);
  expect(r.findings.some((f) => f.code === "MODEL")).toBe(true);
});
