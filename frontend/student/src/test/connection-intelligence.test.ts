import { it, expect, describe } from "vitest";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: m,
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const part = (id: string, type: string, extra = {}) => ({ id, type, x: 0, z: 0, rot: 0, ...extra });
const fixture = (): ArchiveData => ({
  parts: [part("u", "arduino-uno"), part("s", "sg90"), part("b", "power-source", { voltage: 5 })],
  wires: [],
});
const wire = (d: ArchiveData, a: string, ap: string, b: string, bp: string) => {
  const pin = (id: string, name: string) => {
    const p = d.parts.find((p) => p.id === id)!;
    const index = CATALOG_MAP[p.type]!.pins.findIndex((p) => p.name === name);
    if (index < 0) throw Error(p.type + ":" + name);
    return index;
  };
  d.wires.push({
    id: "w" + d.wires.length,
    from: { partId: a, pin: pin(a, ap) },
    to: { partId: b, pin: pin(b, bp) },
    color: "#912abb",
  });
};
const run = (d: ArchiveData, corrections = false) =>
  analyzeCircuit(d, models, "en", {}, "", corrections, DEFAULT_KNOWLEDGE, {
    virtualProfiles: true,
  });
describe("connection-centred electrical acceptance", () => {
  it("A: infers servo VCC GPIO supply misuse without a declared current", () => {
    const d = fixture();
    wire(d, "s", "VCC", "u", "D8");
    const r = run(d);
    expect(
      r.findings.filter((f) => f.code === "GPIO_POWER" && f.severity === "error"),
    ).toHaveLength(1);
    expect(r.findings.find((f) => f.code === "GPIO_POWER")?.wireIds).toContain("w0");
    expect(r.findings.find((f) => f.code === "GPIO_POWER")?.reason).not.toMatch(
      /stall.*[0-9]+.*mA/i,
    );
  });
  it("B: infers D2 servo pulses and distinguishes readiness from hardware PWM", () => {
    const d = fixture();
    wire(d, "s", "SIGNAL", "u", "D2");
    const r = run(d);
    expect(r.findings.filter((f) => f.code === "SERVO_TIMING")).toHaveLength(1);
    expect(
      r.findings.some(
        (f) => f.severity === "error" && ["CAPABILITY", "FUNCTION_DIRECTION"].includes(f.code),
      ),
    ).toBe(false);
    expect(r.findings.some((f) => f.code === "CAPABILITY_UNKNOWN" && f.pins.includes("u:D2"))).toBe(
      false,
    );
  });
  it("C: emits one primary static signal fault and clears it after moving to D2", () => {
    const d = fixture();
    wire(d, "s", "SIGNAL", "u", "GND1");
    expect(run(d).findings.filter((f) => f.code === "SIGNAL_CONSTANT")).toHaveLength(1);
    d.wires = [];
    wire(d, "s", "SIGNAL", "u", "D2");
    expect(run(d).findings.filter((f) => f.code === "SIGNAL_CONSTANT")).toHaveLength(0);
  });
  it("D: groups the missing servo ground, identifies GND, then clears it", () => {
    const d = fixture();
    wire(d, "s", "SIGNAL", "u", "D2");
    wire(d, "s", "VCC", "b", "PLUS");
    wire(d, "b", "MINUS", "u", "GND1");
    const r = run(d);
    expect(r.findings.filter((f) => f.code === "GROUND" && f.pins.includes("s:GND"))).toHaveLength(
      1,
    );
    wire(d, "s", "GND", "u", "GND2");
    expect(run(d).findings.filter((f) => f.code === "GROUND")).toHaveLength(0);
  });
  it("E/J: counts one short root across all connected wires, retaining independent shorts", () => {
    const d = fixture();
    wire(d, "b", "PLUS", "u", "5V");
    wire(d, "b", "MINUS", "u", "GND1");
    wire(d, "b", "PLUS", "b", "MINUS");
    let r = run(d);
    expect(r.findings.filter((f) => f.code === "SHORT_SOURCE")).toHaveLength(1);
    expect(r.findings.find((f) => f.code === "SHORT_SOURCE")?.wireIds).toHaveLength(3);
    d.parts.push(part("b2", "power-source", { voltage: 9 }));
    wire(d, "b2", "PLUS", "b2", "MINUS");
    r = run(d);
    expect(r.findings.filter((f) => f.code === "SHORT_SOURCE")).toHaveLength(2);
  });
  it("F: 9V at UNO 5V uses rail evidence, never VIN limits", () => {
    const d = fixture();
    d.parts.find((p) => p.id === "b")!.voltage = 9;
    wire(d, "b", "PLUS", "u", "5V");
    wire(d, "b", "MINUS", "u", "GND1");
    const r = run(d),
      f = r.findings.find((f) => f.code === "VOLTAGE" && f.pins.includes("u:5V"));
    expect(f?.severity).toBe("error");
    expect(f?.evidenceIds).toContain("uno-5v-rail");
    expect(f?.evidenceIds).not.toContain("uno-vin");
    expect(f?.reason).toContain("9 V");
  });
  it("G: 5V nominal direct feeding has specific conditions, not unknown power path", () => {
    const d = fixture();
    wire(d, "b", "PLUS", "u", "5V");
    wire(d, "b", "MINUS", "u", "GND1");
    const r = run(d);
    expect(r.findings.some((f) => f.code === "DIRECT_RAIL")).toBe(true);
    expect(r.findings.some((f) => f.code === "POWER_PATH" && f.partIds.includes("u"))).toBe(false);
    expect(r.findings.some((f) => f.code === "VOLTAGE" && f.severity === "error")).toBe(false);
  });
  it("I: revalidates a GPIO-supply proposal, never mutates the original graph", () => {
    const d = fixture();
    wire(d, "s", "VCC", "u", "D8");
    wire(d, "s", "GND", "b", "MINUS");
    wire(d, "u", "GND1", "b", "MINUS");
    const before = JSON.stringify(d),
      r = run(d, true),
      f = r.findings.find((f) => f.code === "GPIO_POWER");
    expect(f?.corrections.length).toBeGreaterThan(0);
    for (const fix of f?.corrections ?? []) {
      const changed = structuredClone(d);
      changed.wires.find((w) => w.id === fix.wireId)![fix.end] = {
        partId: fix.partId,
        pin: fix.pin,
      };
      expect(run(changed).findings.some((f) => f.code === "GPIO_POWER")).toBe(false);
    }
    expect(JSON.stringify(d)).toBe(before);
  });
  it("does not call unavailable current data a confirmed overload", () => {
    const d = fixture();
    wire(d, "s", "VCC", "b", "PLUS");
    wire(d, "s", "GND", "b", "MINUS");
    const r = run(d);
    for (const f of r.findings.filter(
      (f) => f.code === "POWER_BUDGET" && f.severity === "information",
    )) {
      expect(f.title).toMatch(/missing/);
      expect(f.reason).toContain("not a confirmed overload");
    }
  });
});

it("revalidates a static-servo signal correction regardless of component ordering", () => {
  const d = fixture();
  d.parts.reverse();
  wire(d, "s", "SIGNAL", "u", "GND1");
  const before = JSON.stringify(d),
    r = run(d, true),
    f = r.findings.find((f) => f.code === "SIGNAL_CONSTANT");
  expect(f?.corrections.length).toBeGreaterThan(0);
  for (const fix of f?.corrections ?? []) {
    const changed = structuredClone(d);
    changed.wires.find((w) => w.id === fix.wireId)![fix.end] = { partId: fix.partId, pin: fix.pin };
    expect(run(changed).findings.some((f) => f.code === "SIGNAL_CONSTANT")).toBe(false);
  }
  expect(JSON.stringify(d)).toBe(before);
});
it("revalidates suggested ADC alternatives from the actual controller capability map", () => {
  const d: ArchiveData = { parts: [part("u", "arduino-uno"), part("l", "lm35")], wires: [] };
  wire(d, "l", "OUT", "u", "D7");
  const r = run(d, true),
    f = r.findings.find((f) => f.code === "FUNCTION_ADC");
  expect(f?.corrections.length).toBeGreaterThan(0);
  for (const fix of f?.corrections ?? []) {
    expect(fix.pinName).toMatch(/^A[0-5]$/);
    const changed = structuredClone(d);
    changed.wires.find((w) => w.id === fix.wireId)![fix.end] = { partId: fix.partId, pin: fix.pin };
    expect(run(changed).findings.some((f) => f.code === "FUNCTION_ADC")).toBe(false);
  }
});

it.each([
  ["arduino-uno", "D8"],
  ["arduino-nano", "D8"],
  ["arduino-mega", "D8"],
  ["esp32", "GPIO27"],
  ["esp8266", "D1"],
  ["raspberry-pi-4", "GPIO17"],
])(
  "rejects servo GPIO supply on %s %s using an explicit virtual capability profile",
  (type, pin) => {
    const d: ArchiveData = { parts: [part("u", type!), part("s", "sg90")], wires: [] };
    wire(d, "s", "VCC", "u", pin!);
    expect(run(d).findings.some((f) => f.code === "GPIO_POWER" && f.severity === "error")).toBe(
      true,
    );
  },
);
it("accepts a flexible ESP32 I2C route conditionally, never as a fixed-mapping error", () => {
  const d: ArchiveData = { parts: [part("u", "esp32"), part("o", "oled")], wires: [] };
  wire(d, "o", "SDA", "u", "GPIO27");
  const r = run(d);
  expect(r.findings.some((f) => f.code === "FLEXIBLE_BUS")).toBe(true);
  expect(r.findings.some((f) => f.code === "CAPABILITY" && f.severity === "error")).toBe(false);
});
it("keeps ESP32 input-only pins invalid for bidirectional I2C routing", () => {
  const d: ArchiveData = { parts: [part("u", "esp32"), part("o", "oled")], wires: [] };
  wire(d, "o", "SDA", "u", "GPIO34");
  expect(run(d).findings.some((f) => f.code === "CAPABILITY" && f.severity === "error")).toBe(true);
});
