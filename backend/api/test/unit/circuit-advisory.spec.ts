import { analyzeCircuit, electricalFingerprint } from "../../src/circuit-advisory/engine";
import { retrieveEvidence, EVIDENCE } from "../../src/circuit-advisory/knowledge";
import {
  checkedFocus,
  CircuitAdvisoryService,
} from "../../src/circuit-advisory/advisory.controller";
import { models, base, part, wire } from "./advisory-fixtures";
import type { Actor } from "../../src/common/security/identity";
import type { WiringLanguage } from "../../../../shared/contracts/circuit-advisory";
const run = (data = base(), lang: WiringLanguage = "en", roles = {}) =>
  analyzeCircuit(data, models, lang, roles);
const codes = (data = base()) => run(data).findings.flatMap((f) => [f.code,...(f.relatedConsequences??[]).map(x=>x.code)]);
it.each(["ar", "en", "mixed"] as const)(
  "checks a valid powered UNO without declaring physical safety (%s)",
  (lang) => {
    const r = run(base(), lang);
    expect(r.findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(r.status).toBe("needs_information");
    expect(r.findings.some((f) => f.code === "POWER_BUDGET")).toBe(true);
    expect(r.scopeNote).toBeTruthy();
    expect(r.engineVersion).toBeTruthy();
  },
);
it.each([0, 6, 13, 24])("flags unverified VIN supply at %s V", (v) => {
  const r = run(base(v));
  expect(r.status).not.toBe("no_detected_issue");
  if (v > 0) expect(r.findings.some((f) => f.code === "VOLTAGE")).toBe(true);
});
it.each([7, 9, 12])("accepts the documented VIN operating input at %s V", (v) =>
  expect(codes(base(v))).not.toContain("VOLTAGE"),
);
it.each(["ar", "en", "mixed"] as const)(
  "offers only a locally rechecked VIN endpoint correction (%s)",
  (lang) => {
    const d = base();
    d.wires[0] = wire(d.parts, "b", "PLUS", "u", "5V");
    const r = run(d, lang);
    const f = r.findings.find((f) => f.code === "VOLTAGE")!;
    expect(f).toBeDefined();
    expect(f.corrections).toHaveLength(1);
    const fix = f.corrections[0]!;
    const next = structuredClone(d);
    next.wires.find((w) => w.id === fix.wireId)![fix.end] = {
      partId: fix.partId,
      pin: fix.pin,
      pinName: fix.pinName,
    };
    expect(run(next, lang).findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(d.wires[0].to.pinName).toBe("5V");
  },
);
it("does not offer a VIN fix when the source is 24 V", () => {
  const d = base(24);
  d.wires[0] = wire(d.parts, "b", "PLUS", "u", "5V");
  expect(run(d).findings.flatMap((f) => f.corrections)).toEqual([]);
});
it("distinguishes board input limits from a 9 V GPIO connection", () => {
  const d = base();
  d.wires[0] = wire(d.parts, "b", "PLUS", "u", "D2");
  expect(codes(d)).toContain("VOLTAGE");
});
it("does not falsely reject a constant 5 V level on an explicitly designated input", () => {
  const d = base(5);
  d.wires[0] = wire(d.parts, "b", "PLUS", "u", "D2");
  expect(
    run(d, "en", { u: { D2: "input" } }).findings.filter(
      (f) => f.code === "POWER_SIGNAL" || f.code === "VOLTAGE",
    ),
  ).toEqual([]);
});
it("requires an unspecified source value instead of guessing", () => {
  const d = base();
  delete d.parts[1]!.voltage;
  expect(codes(d)).toContain("SOURCE_VALUE");
});
it("detects a short through an internal conductive strip", () => {
  const d = base();
  d.parts.push(part("rail", "test-rail"));
  d.wires.push(wire(d.parts, "b", "PLUS", "rail", "P1"), wire(d.parts, "rail", "P2", "b", "MINUS"));
  expect(codes(d)).toContain("SHORT_SOURCE");
});
it("detects a regulator output short to ground", () => {
  const d = base();
  d.wires.push(wire(d.parts, "u", "5V", "u", "GND2"));
  expect(codes(d)).toContain("SHORT_SOURCE");
});
it("distinguishes an open switch from a closed one", () => {
  const d = base();
  d.parts.push(part("s", "power-switch", { enabled: false }));
  d.wires[0] = wire(d.parts, "b", "PLUS", "s", "IN");
  d.wires.push(wire(d.parts, "s", "OUT", "u", "VIN"));
  expect(codes(d)).toContain("POWER_PATH");
  d.parts[2]!.enabled = true;
  expect(codes(d)).not.toContain("POWER_PATH");
  delete d.parts[2]!.enabled;
  expect(codes(d)).toContain("POWER_PATH");
});
it("does not collapse a normal resistor into a wire but detects an explicitly zero-ohm bridge", () => {
  const d = base();
  d.parts.push(part("r", "resistor-220", { resistance: 220 }));
  d.wires.push(wire(d.parts, "b", "PLUS", "r", "P1"), wire(d.parts, "r", "P2", "b", "MINUS"));
  expect(codes(d)).not.toContain("SHORT_SOURCE");
  d.parts[2]!.resistance = 0;
  expect(codes(d)).toContain("SHORT_SOURCE");
});
it("detects output contention across a breadboard-like internal net", () => {
  const d = base();
  d.parts.push(part("u2", "arduino-uno"), part("rail", "test-rail"));
  d.wires.push(wire(d.parts, "u", "D1", "rail", "P1"), wire(d.parts, "rail", "P2", "u2", "D1"));
  expect(codes(d)).toContain("DIRECTION");
});
it("checks powered 5 V outputs reaching ESP32 GPIO through more than one wire", () => {
  const d = base();
  d.parts.push(part("e", "esp32"), part("rail", "test-rail"));
  d.wires.push(wire(d.parts, "u", "GND1", "e", "GND"));
  d.wires.push(wire(d.parts, "u", "D1", "rail", "P1"), wire(d.parts, "rail", "P2", "e", "GPIO21"));
  const r = run(d);
  expect(r.findings.some((f) => f.code === "VOLTAGE" && f.evidenceIds.includes("esp32-io"))).toBe(
    true,
  );
});
it("rejects using classic ESP32 input-only GPIO34 as an output", () => {
  const d = base();
  d.parts.push(part("e", "esp32"));
  d.wires.push(wire(d.parts, "u", "D2", "e", "GPIO34"));
  expect(
    run(d, "en", { e: { GPIO34: "output" } }).findings.some((f) => f.code === "DIRECTION"),
  ).toBe(true);
});
it("checks SDA/SCL roles including UNO A4/A5", () => {
  const d = base();
  d.parts.push(part("l", "lcd-i2c"));
  d.wires.push(wire(d.parts, "u", "A4", "l", "SCL"));
  expect(codes(d)).toContain("I2C");
  d.wires[d.wires.length - 1] = wire(d.parts, "u", "A4", "l", "SDA");
  expect(codes(d)).not.toContain("I2C");
});
it("flags a direct motor load on a GPIO rather than claiming a working motor simulation", () => {
  const d = base();
  d.parts.push(part("m", "dc-motor"));
  d.wires.push(wire(d.parts, "u", "D5", "m", "M1"));
  expect(codes(d)).toContain("LOAD");
});
it("requests a documented LED current limiter and resistor power data", () => {
  const d = base();
  d.parts.push(part("led", "led-red"));
  d.wires.push(wire(d.parts, "u", "D13", "led", "ANODE"));
  expect(codes(d)).toContain("LED");
  d.parts.push(part("r", "resistor-220", { resistance: 220 }));
  d.wires[d.wires.length - 1] = wire(d.parts, "u", "D13", "r", "P1");
  d.wires.push(wire(d.parts, "r", "P2", "led", "ANODE"));
  expect(codes(d)).not.toContain("LED");
  expect(codes(d)).toContain("RESISTOR");
});
it("does not use a module IC absolute maximum as a validated module input rating", () => {
  const d = base();
  d.parts.push(part("driver", "l298n"));
  const r = run(d);
  expect(r.coverage.unverifiedModels).toContain("l298n");
  expect(r.findings.some((f) => f.code === "MODEL" && f.evidenceIds.includes("l298-scope"))).toBe(
    true,
  );
});
it("detects reverse supply polarity and incompatible source paralleling", () => {
  const d = base();
  d.wires[0] = wire(d.parts, "b", "PLUS", "u", "GND1");
  expect(codes(d)).toContain("POLARITY");
  // Both source poles now share ground: one primary short retains polarity as a related consequence.
  const grouped=run(d);expect(grouped.findings.filter(f=>f.code==="SHORT_SOURCE")).toHaveLength(1);expect(grouped.findings.find(f=>f.code==="SHORT_SOURCE")?.relatedConsequences?.some(f=>f.code==="POLARITY")).toBe(true);
  const reversed=base();reversed.wires=[wire(reversed.parts,"b","PLUS","u","GND1"),wire(reversed.parts,"b","MINUS","u","VIN")];expect(codes(reversed)).toContain("POLARITY");
  const d2 = base();
  d2.parts.push(part("b2", "power-source", { voltage: 9 }));
  d2.wires.push(wire(d2.parts, "b2", "PLUS", "b", "PLUS"));
  expect(codes(d2)).toContain("SOURCE_CONFLICT");
});
it("checks a missing ground across connected signal partners", () => {
  const d = base();
  d.parts.push(part("e", "esp32"));
  d.wires.push(wire(d.parts, "u", "D2", "e", "GPIO21"));
  expect(codes(d)).toContain("GROUND");
});
it("returns meaningful information for an empty circuit", () =>
  expect(run({ parts: [], wires: [] }).findings[0]?.code).toBe("EMPTY"));
it("cache ignores layout and wire color, but changes with values, state, pin roles, model revision and endpoints", () => {
  const d = base(),
    first = electricalFingerprint(d, models);
  const cosmetic = structuredClone(d);
  cosmetic.parts[0]!.x = 100;
  cosmetic.parts[0]!.rot = 3;
  cosmetic.wires[0]!.color = "#abcdef";
  cosmetic.wires[0]!.ctrl = [1, 2];
  expect(electricalFingerprint(cosmetic, models)).toBe(first);
  for (const update of [
    (x: typeof d) => {
      x.parts[1]!.voltage = 12;
    },
    (x: typeof d) => {
      x.wires[0] = wire(x.parts, "b", "PLUS", "u", "5V");
    },
    (x: typeof d) => {
      x.parts[0]!.enabled = false;
    },
  ]) {
    const next = structuredClone(d);
    update(next);
    expect(electricalFingerprint(next, models)).not.toBe(first);
  }
  expect(electricalFingerprint(d, models, { u: { D2: "output" } })).not.toBe(first);
  expect(
    electricalFingerprint(
      d,
      models.map((m) => ({ ...m, version: m.version + 1 })),
    ),
  ).not.toBe(first);
});
it("retrieves exact scope and rejects invented model explanations, pins, prose or citations from AI", () => {
  const d = base();
  d.wires[0] = wire(d.parts, "b", "PLUS", "u", "5V");
  const r = run(d),
    f = r.findings[0]!;
  expect(
    retrieveEvidence(["arduino-uno"], ["uno-vin"], "VIN voltage").some((e) => e.id === "uno-vin"),
  ).toBe(true);
  expect(checkedFocus({ focusIds: [f.id], evidenceIds: f.evidenceIds }, r)).not.toBeNull();
  for (const raw of [
    null,
    [],
    {},
    { focusIds: ["invented"], evidenceIds: [] },
    { focusIds: [f.id], evidenceIds: ["made-up"] },
    { focusIds: [f.id], evidenceIds: [] },
    { focusIds: [], evidenceIds: [], action: "connect 12 V to GPIO" },
  ])
    expect(checkedFocus(raw, r)).toBeNull();
  expect(EVIDENCE.every((e) => !e.url || e.url.startsWith("https://"))).toBe(true);
});

it("does not transfer electrical limits from a known model to an unreviewed model revision", () => {
  const d = base(24);
  d.parts[0]!.modelVersion = 2;
  const revised = models.map((m) => (m.id === "arduino-uno" ? { ...m, version: 2 } : m));
  const r = analyzeCircuit(d, revised, "en");
  expect(r.coverage.unverifiedModels).toContain("arduino-uno");
  expect(r.findings.some((f) => f.code === "VOLTAGE" && f.evidenceIds.includes("uno-vin"))).toBe(
    false,
  );
  expect(r.status).toBe("needs_information");
});
it("keeps mains terminals and high source voltage outside the low-voltage review scope", () => {
  const d = base(220);
  expect(codes(d)).toContain("SCOPE");
  const mains = models.find((m) => m.id === "s-60-12");
  if (mains) {
    const x = base();
    x.parts.push(part("mains", "s-60-12"));
    x.wires.push(wire(x.parts, "u", "5V", "mains", "L"));
    expect(codes(x)).toContain("SCOPE");
  }
});
it("reports incompatible jumper ends separately from electrical voltage checks", () => {
  const d = base();
  d.wires[0]!.type = "jumper-mm";
  expect(codes(d)).toContain("CONNECTOR");
});

it("does not describe closed switch terminals as programmable GPIO even when catalog marks them digital/io", () => {
  const d = base();
  d.parts.push(part("s", "power-switch", { enabled: true }));
  d.wires = [
    wire(d.parts, "b", "PLUS", "s", "IN"),
    wire(d.parts, "s", "OUT", "u", "VIN"),
    wire(d.parts, "b", "MINUS", "u", "GND1"),
  ];
  const actual = models.map((m) =>
    m.id === "power-switch"
      ? { ...m, pins: m.pins.map((p) => ({ ...p, kind: "digital", direction: "io" })) }
      : m,
  );
  const r = analyzeCircuit(d, actual, "mixed");
  expect(r.findings.some((f) => f.code === "MODE" && f.partIds.includes("s"))).toBe(false);
  expect(r.findings.filter((f) => f.severity === "error")).toEqual([]);
});

const dataset = require("../../src/circuit-advisory/data/wiring-knowledge.v6.json");
const seedTool = require("../../tools/wiring-knowledge-seed.cjs");
it("validates the portable seed, reviewed source links and checksum", () => {
  expect(() => seedTool.validate(dataset)).not.toThrow();
  expect(seedTool.checksum(dataset)).toHaveLength(64);
  const broken = structuredClone(dataset);
  broken.facts[0].evidenceIds = ["invented"];
  expect(() => seedTool.validate(broken)).toThrow("Missing source");
});
it.each((dataset.cases as any[]).map((c: any) => [c.id, c] as [string, any]))(
  "seed network %s matches canonical pins and declared checks",
  (_id, c: any) => {
    const data = {
      parts: c.parts,
      wires: c.connections.map(([a, an, b, bn]: string[], i: number) => ({
        ...wire(c.parts, a, an, b, bn),
        id: c.id + ":" + i,
      })),
    };
    const r = analyzeCircuit(data, models, "ar", c.pinRoles);
    expect(r.status).toBe(c.expected.status);
    const codes = r.findings.flatMap((f) => [f.code,...(f.relatedConsequences??[]).map(x=>x.code)]);
    for (const code of c.expected.requiredCodes) expect(codes).toContain(code);
    for (const code of c.expected.forbiddenCodes) expect(codes).not.toContain(code);
    expect(r.evidence.map((e) => e.id)).toEqual(
      expect.arrayContaining(r.findings.flatMap((f) => f.evidenceIds)),
    );
  },
);

it("retrieves relevant local cases but never unrelated hardware examples", () => {
  const { retrieveCases } = require("../../src/circuit-advisory/knowledge");
  const selected = retrieveCases(dataset, ["arduino-uno", "power-source"], "9V 5V", ["VOLTAGE"]);
  expect(selected.some((c: any) => c.id === "uno-9v-to-5v")).toBe(true);
  expect(
    selected.some((c: any) => c.parts.some((p: any) => p.type === "esp32" || p.type === "lm35")),
  ).toBe(false);
});
it("knowledge facts and corpus changes invalidate the cached electrical fingerprint", () => {
  const a = electricalFingerprint(base(), models, {}, dataset);
  const b = structuredClone(dataset);
  b.facts[0].max = 11;
  expect(electricalFingerprint(base(), models, {}, b)).not.toBe(a);
});
