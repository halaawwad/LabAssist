import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import { it, expect } from "vitest";
import fixtures from "./fixtures/wiring-atlas-remediation.json";
const cases = fixtures as unknown as (Omit<(typeof fixtures)[number], "data" | "conditions"> & {
  data: TestData;
  conditions: TestConditions;
})[];
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "../lib/lab/catalog";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
it.each(
  cases.filter(
    (c) => !c.data.parts.some((p: { type: string }) => ["sg90", "mg995"].includes(p.type)),
  ),
)("%s never uses servo-specific static-signal copy without an affected servo", (c) => {
  const r = analyzeCircuit(
    c.data as TestData,
    models,
    "en",
    {},
    "",
    false,
    DEFAULT_KNOWLEDGE,
    c.conditions as TestConditions,
  );
  for (const f of r.findings.filter((f) => f.code === "SIGNAL_CONSTANT")) {
    expect(f.title).not.toMatch(/servo/i);
    expect(f.evidenceIds).not.toContain("sg90-maker");
  }
});
it("C05-C retains the ESP8266 overvoltage fault and does not call the controller a servo", () => {
  const c = cases.find((c) => c.id === "C05-C")!;
  const r = analyzeCircuit(
    c.data as TestData,
    models,
    "en",
    {},
    "",
    false,
    DEFAULT_KNOWLEDGE,
    c.conditions as TestConditions,
  );
  expect(r.findings.some((f) => f.code === "VOLTAGE" && f.severity === "error")).toBe(true);
  expect(
    r.findings.filter((f) => f.code === "SIGNAL_CONSTANT").every((f) => !f.title.includes("servo")),
  ).toBe(true);
});

it.each([3, 4.8, 5, 6.6, 9])(
  "activates the reviewed MG995 supply interval automatically at %sV, without inventing stall current",
  (voltage) => {
    const pins = CATALOG_MAP["mg995"]!.pins,
      source = CATALOG_MAP["power-source"]!.pins;
    const index = (a: { name: string }[], n: string) => a.findIndex((p) => p.name === n);
    const d = {
      parts: [
        { id: "s", type: "power-source", voltage, x: 0, z: 0, rot: 0 },
        { id: "m", type: "mg995", x: 4, z: 0, rot: 0 },
      ],
      wires: [
        {
          id: "vcc",
          from: { partId: "s", pin: index(source, "PLUS") },
          to: { partId: "m", pin: index(pins, "VCC") },
          color: "#ff0000",
        },
        {
          id: "gnd",
          from: { partId: "s", pin: index(source, "MINUS") },
          to: { partId: "m", pin: index(pins, "GND") },
          color: "#000000",
        },
      ],
    };
    const r = analyzeCircuit(d as TestData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
      virtualProfiles: true,
    });
    const f = r.findings.find(
      (f) => f.evidenceIds.includes("source-v22-soldered109042") && f.code === "VOLTAGE",
    );
    expect(!!f).toBe(voltage < 4.8 || voltage > 6.6);
    if (f) {
      expect(f.wireIds).toContain("vcc");
      expect(f.pins).toContain("m:VCC");
    }
    expect(
      DEFAULT_KNOWLEDGE.facts.some((f) => f.model === "mg995" && f.quantity === "stall_current"),
    ).toBe(false);
  },
);

it("activates nominal HC-SR04 load evidence without inventing a maximum", () => {
  const d = {
    parts: [
      { id: "s", type: "power-source", voltage: 5, x: 0, z: 0, rot: 0 },
      { id: "h", type: "hc-sr04", x: 4, z: 0, rot: 0 },
    ],
    wires: [] as TestData["wires"],
  };
  for (const [a, b] of [
    ["PLUS", "VCC"],
    ["MINUS", "GND"],
  ] as const)
    d.wires.push({
      id: a,
      from: { partId: "s", pin: CATALOG_MAP["power-source"]!.pins.findIndex((p) => p.name === a) },
      to: { partId: "h", pin: CATALOG_MAP["hc-sr04"]!.pins.findIndex((p) => p.name === b) },
      color: "#000",
    });
  const r = analyzeCircuit(d as TestData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
    virtualProfiles: true,
  });
  const load = r.findings.find((f) => f.code === "DOCUMENTED_LOAD");
  expect(load?.reason).toContain("nominal 15 mA");
  expect(load?.reason).not.toContain("undefined");
  expect(load?.reason).not.toContain("typical 15");
  expect(r.findings.some((f) => f.code === "DOCUMENTED_SUPPLY")).toBe(true);
});

it("does not show a generic unidentified-model title for the already reviewed MG995", () => {
  const c = cases.find((c) => c.id === "C25-A")!;
  const r = analyzeCircuit(c.data as TestData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
    virtualProfiles: true,
  });
  expect(r.findings.some((f) => f.code === "MODEL" && f.partIds.includes("dut"))).toBe(false);
  const scope = r.findings.find((f) => f.code === "PROFILE_SCOPE" && f.partIds.includes("dut"));
  expect(scope?.reason).toContain("reviewed virtual profile is loaded automatically");
  expect(r.status).toBe("needs_information");
  expect(r.findings.some((f) => f.code === "DOCUMENTED_SUPPLY")).toBe(true);
});
it("scopes static-signal copy to affected components even if an unrelated servo exists elsewhere", () => {
  const c = structuredClone(cases.find((c) => c.id === "C05-C")!);
  c.data.parts.push({
    id: "unrelated-servo",
    type: "sg90",
    x: 20,
    z: 20,
    rot: 0,
  } as TestData["parts"][number]);
  const r = analyzeCircuit(
    c.data as TestData,
    models,
    "en",
    {},
    "",
    false,
    DEFAULT_KNOWLEDGE,
    c.conditions as TestConditions,
  );
  expect(
    r.findings
      .filter((f) => f.code === "SIGNAL_CONSTANT")
      .every((f) => !f.title.toLowerCase().includes("servo")),
  ).toBe(true);
});

it.each([220, 470, 1000])(
  "RGB per-color projections agree numerically at %s ohms without asserting operational readiness",
  (resistance) => {
    const c = structuredClone(cases.find((c) => c.id === "C38-A")!);
    for (const p of c.data.parts) if (p.type === "resistor-variable") p.resistance = resistance;
    const r = analyzeCircuit(c.data as TestData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
      virtualProfiles: true,
    });
    for (const [channel, vf] of [
      ["R", 1.9],
      ["G", 3.3],
      ["B", 3.3],
    ] as const) {
      const f = r.findings.find(
        (f) => f.code === "DOCUMENTED_LED_PROJECTION" && f.reason.includes("for " + channel + ":"),
      );
      expect(f?.evidenceIds).toContain("kingbright-rgb-v19");
      const value = Number(f?.reason.match(/I=([0-9.]+) mA/)?.[1]);
      expect(Math.abs(value - ((5 - vf) / resistance) * 1000)).toBeLessThan(0.001);
      expect(f?.wireIds.length).toBeGreaterThan(0);
    }
    expect(r.status).toBe("needs_information");
    expect(r.findings.filter((f) => f.severity === "error")).toEqual([]);
  },
);
it("does not present an input-only GPIO as an achievable LED driver", () => {
  const d = {
    parts: [
      { id: "e", type: "esp32", x: 0, z: 0, rot: 0 },
      { id: "rgb", type: "led-rgb", x: 4, z: 0, rot: 0 },
      { id: "r", type: "resistor-variable", resistance: 220, x: 2, z: 2, rot: 0 },
    ],
    wires: [] as TestData["wires"],
  };
  const wire = (a: string, ap: string, b: string, bp: string) => {
    const type = (id: string) => d.parts.find((p) => p.id === id)!.type;
    d.wires.push({
      id: "w" + d.wires.length,
      from: { partId: a, pin: CATALOG_MAP[type(a)]!.pins.findIndex((p) => p.name === ap) },
      to: { partId: b, pin: CATALOG_MAP[type(b)]!.pins.findIndex((p) => p.name === bp) },
      color: "#000",
    });
  };
  wire("e", "GPIO34", "r", "P1");
  wire("r", "P2", "rgb", "R");
  wire("rgb", "COMMON", "e", "GND");
  const r = analyzeCircuit(d as TestData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
    virtualProfiles: true,
  });
  expect(r.findings.some((f) => f.code === "DOCUMENTED_LED_PROJECTION")).toBe(false);
});
