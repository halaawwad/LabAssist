import { it, expect } from "vitest";
import {
  solveDc,
  thevenin,
  solveForwardLeds,
} from "../../../../backend/api/src/circuit-advisory/dc-solver";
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
const p = (id: string, type: string, extra = {}) => ({ id, type, x: 0, z: 0, rot: 0, ...extra });
function connect(d: ArchiveData, a: string, an: string, b: string, bn: string) {
  const ix = (id: string, n: string) =>
    CATALOG_MAP[d.parts.find((p) => p.id === id)!.type]!.pins.findIndex((p) => p.name === n);
  d.wires.push({
    id: "w" + d.wires.length,
    from: { partId: a, pin: ix(a, an) },
    to: { partId: b, pin: ix(b, bn) },
    color: "#000",
    type: "power",
    gauge: 22,
  });
}
function led(ohms: number) {
  const d: ArchiveData = {
    parts: [
      p("s", "power-source", { voltage: 5 }),
      p("r", "resistor-variable", { resistance: ohms }),
      p("l", "led-red"),
    ],
    wires: [],
  };
  connect(d, "s", "PLUS", "r", "P1");
  connect(d, "r", "P2", "l", "ANODE");
  connect(d, "l", "CATHODE", "s", "MINUS");
  return d;
}
const check = (d: ArchiveData) =>
  analyzeCircuit(d, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, { virtualProfiles: true });
it("solves series resistance without memorized circuit recipes", () => {
  const t = thevenin(
    [
      { id: "r1", a: "p", b: "m", ohms: 100 },
      { id: "r2", a: "m", b: "a", ohms: 120 },
    ],
    [{ id: "s", a: "p", b: "g", volts: 5 }],
    "a",
    "g",
  );
  expect(t.volts).toBeCloseTo(5);
  expect(t.ohms).toBeCloseTo(220);
});
it("solves parallel resistance", () => {
  expect(
    thevenin(
      [
        { id: "a", a: "p", b: "l", ohms: 440 },
        { id: "b", a: "p", b: "l", ohms: 440 },
      ],
      [{ id: "s", a: "p", b: "g", volts: 5 }],
      "l",
      "g",
    ).ohms,
  ).toBeCloseTo(220);
});
it("solves a loaded divider by KCL rather than assuming an unloaded divider", () => {
  const r = solveDc(
    [
      { id: "top", a: "p", b: "m", ohms: 1000 },
      { id: "bottom", a: "m", b: "g", ohms: 1000 },
      { id: "load", a: "m", b: "g", ohms: 1000 },
    ],
    [{ id: "s", a: "p", b: "g", volts: 9 }],
    "g",
  );
  expect(r.voltages.get("m")).toBeCloseTo(3);
});
it("rejects floating unsupported boundaries instead of returning a safe result", () => {
  expect(() => solveDc([{ id: "r", a: "a", b: "b", ohms: 220 }], [], "g")).toThrow();
});
it("calculates the conditional 5 ohm LED estimate of 600mA and resistor power", () => {
  const r = check(led(5));
  expect(r.findings.find((f) => f.code === "DC_LED_CURRENT")?.reason).toContain("600.00 mA");
  expect(r.findings.find((f) => f.code === "DC_RESISTOR_RATING")?.reason).toContain("1.8000 W");
});
it("calculates 13.64mA for 220 ohms without falsely reporting excessive current", () => {
  const r = check(led(220));
  expect(r.findings.find((f) => f.code === "DC_ESTIMATE")?.reason).toContain("13.64 mA");
  expect(r.findings.some((f) => f.code === "DC_LED_CURRENT")).toBe(false);
});
it("detects a bypassed current limiting resistor", () => {
  const d = led(220);
  connect(d, "r", "P1", "r", "P2");
  expect(check(d).findings.some((f) => f.code === "DC_LED_LIMIT")).toBe(true);
});
it("does not mistake a parallel resistor for LED series protection", () => {
  const d = led(220);
  d.wires = [];
  connect(d, "s", "PLUS", "l", "ANODE");
  connect(d, "s", "MINUS", "l", "CATHODE");
  connect(d, "r", "P1", "l", "ANODE");
  connect(d, "r", "P2", "l", "CATHODE");
  expect(check(d).findings.some((f) => f.code === "DC_LED_LIMIT")).toBe(true);
});
it("recalculates after arbitrary resistance and source voltage changes", () => {
  const d = led(100);
  expect(check(d).findings.find((f) => f.code === "DC_LED_CURRENT")?.reason).toContain("30.00 mA");
  d.parts[0]!.voltage = 3;
  expect(check(d).findings.find((f) => f.code === "DC_ESTIMATE")?.reason).toContain("10.00 mA");
});
it.each(["5V", "3V3"])("detects a virtual Arduino %s rail directly shorted to ground", (pin) => {
  const d: ArchiveData = { parts: [p("u", "arduino-uno")], wires: [] };
  connect(d, "u", pin, "u", "GND1");
  expect(check(d).findings.some((f) => f.code === "SHORT_SOURCE" && f.severity === "error")).toBe(
    true,
  );
});
it("uses known 220 ohms and infers two GPIO LED control without mandatory dropdowns", () => {
  const d: ArchiveData = {
    parts: [p("u", "arduino-uno"), p("r", "resistor-220"), p("l", "led-red")],
    wires: [],
  };
  connect(d, "u", "D10", "r", "P1");
  connect(d, "r", "P2", "l", "ANODE");
  connect(d, "l", "CATHODE", "u", "D3");
  const r = check(d);
  expect(r.findings.find((f) => f.code === "DC_ESTIMATE")?.reason).toContain("13.64 mA");
  expect(r.findings.some((f) => ["MODE", "CONNECTOR"].includes(f.code))).toBe(false);
  expect(r.findings.some((f) => f.code === "GPIO_LED_RETURN")).toBe(true);
});
it("infers servo pulses automatically on a valid ordinary digital pin", () => {
  const d: ArchiveData = { parts: [p("u", "arduino-uno"), p("s", "sg90")], wires: [] };
  connect(d, "u", "D7", "s", "SIGNAL");
  const r = check(d);
  expect(
    r.findings.some((f) => ["SIGNAL_CONFIGURATION", "FUNCTION_DIRECTION"].includes(f.code)),
  ).toBe(false);
});

it.each(["off", "unknown", "external"] as const)(
  "does not assume virtual USB when board power is %s",
  (mode) => {
    const d: ArchiveData = {
      parts: [p("u", "arduino-uno"), p("r", "resistor-220"), p("l", "led-red")],
      wires: [],
    };
    connect(d, "u", "5V", "r", "P1");
    connect(d, "r", "P2", "l", "ANODE");
    connect(d, "l", "CATHODE", "u", "GND1");
    const auto = check(d);
    expect(auto.findings.find((f) => f.code === "DC_ESTIMATE")?.reason).toContain("13.64 mA");
    const override = analyzeCircuit(d, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
      virtualProfiles: true,
      boardPowerModes: { u: mode },
    });
    expect(override.findings.some((f) => f.code === "DC_ESTIMATE")).toBe(false);
    expect(override.findings.some((f) => f.code === "DC_UNSUPPORTED")).toBe(true);
  },
);

it("solves two LED branches sharing a source and upstream resistor simultaneously", () => {
  const r = solveForwardLeds(
    [
      { id: "shared", a: "p", b: "m", ohms: 100 },
      { id: "r1", a: "m", b: "a", ohms: 100 },
      { id: "r2", a: "m", b: "b", ohms: 100 },
    ],
    [{ id: "s", a: "p", b: "g", volts: 5 }],
    [
      { id: "l1", a: "a", b: "g", forwardV: 2 },
      { id: "l2", a: "b", b: "g", forwardV: 2 },
    ],
  );
  expect(r.ledCurrents.get("l1")).toBeCloseTo(0.01);
  expect(r.ledCurrents.get("l2")).toBeCloseTo(0.01);
  expect(r.resistorPower.get("shared")).toBeCloseTo(0.04);
});
it("solves two series LEDs with the same current", () => {
  const r = solveForwardLeds(
    [{ id: "r", a: "p", b: "a", ohms: 100 }],
    [{ id: "s", a: "p", b: "g", volts: 5 }],
    [
      { id: "l1", a: "a", b: "m", forwardV: 2 },
      { id: "l2", a: "m", b: "g", forwardV: 2 },
    ],
  );
  expect(r.ledCurrents.get("l1")).toBeCloseTo(0.01);
  expect(r.ledCurrents.get("l2")).toBeCloseTo(0.01);
});
it("keeps two intentionally independent LED power domains independent", () => {
  const r = solveForwardLeds(
    [
      { id: "r1", a: "p1", b: "a1", ohms: 220 },
      { id: "r2", a: "p2", b: "a2", ohms: 1000 },
    ],
    [
      { id: "s1", a: "p1", b: "g1", volts: 5 },
      { id: "s2", a: "p2", b: "g2", volts: 9 },
    ],
    [
      { id: "l1", a: "a1", b: "g1", forwardV: 2 },
      { id: "l2", a: "a2", b: "g2", forwardV: 2 },
    ],
  );
  expect(r.ledCurrents.get("l1")).toBeCloseTo(3 / 220);
  expect(r.ledCurrents.get("l2")).toBeCloseTo(0.007);
});
it("does not pretend an impossible forward operating point is safe", () => {
  expect(() =>
    solveForwardLeds(
      [{ id: "r", a: "p", b: "a", ohms: 220 }],
      [{ id: "s", a: "p", b: "g", volts: 1 }],
      [{ id: "l1", a: "a", b: "g", forwardV: 2 }],
    ),
  ).toThrow();
});
it("analyzes an unseen complete two-branch circuit through the public graph engine", () => {
  const d = led(220);
  d.parts.push(p("r2", "resistor-variable", { resistance: 1000 }), p("l2", "led-red"));
  connect(d, "s", "PLUS", "r2", "P1");
  connect(d, "r2", "P2", "l2", "ANODE");
  connect(d, "l2", "CATHODE", "s", "MINUS");
  const review = check(d);
  expect(review.findings.filter((f) => f.code === "DC_ESTIMATE")).toHaveLength(2);
  expect(review.findings.some((f) => f.code === "DC_UNSUPPORTED")).toBe(false);
});
