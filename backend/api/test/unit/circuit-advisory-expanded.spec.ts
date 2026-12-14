import { analyzeCircuit, electricalFingerprint } from "../../src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../src/circuit-advisory/knowledge-store";
import { generateScenarios, scenarioModels, graph, part } from "../../tools/wiring-scenarios";
import { validateConditions } from "../../src/circuit-advisory/conditions";
import { buildCircuitGraph } from "../../src/circuit-advisory/graph";
const scenarios = generateScenarios();
for (const s of scenarios)
  it(`${s.category}: ${s.id}`, () => {
    const r = analyzeCircuit(
      s.data,
      scenarioModels.filter((m) => s.data.parts.some((p) => p.type === m.id)),
      "en",
      s.roles,
      "",
      true,
      DEFAULT_KNOWLEDGE,
      s.conditions,
    );
    const codes = r.findings.flatMap((f) => [f.code,...(f.relatedConsequences??[]).map(x=>x.code)]);
    for (const code of s.required) expect(codes).toContain(code);
    for (const code of s.forbidden) expect(codes).not.toContain(code);
    for (const f of r.findings)
      expect(r.evidence.map((e) => e.id)).toEqual(expect.arrayContaining(f.evidenceIds));
  });
it("generates distinct electrical graphs/conditions, not renamed quota duplicates", () => {
  const signatures = scenarios.map((s) =>
    electricalFingerprint(s.data, scenarioModels, s.roles, DEFAULT_KNOWLEDGE, s.conditions),
  );
  expect(new Set(signatures).size).toBe(signatures.length);
});
const basic = { parts: [part("u", "arduino-uno")], wires: [] };
it.each([
  null,
  [],
  3,
  { invented: 1 },
  { sourceLimitsA: { missing: 1 } },
  { sourceLimitsA: { u: 0 } },
  { sourceLimitsA: { u: Infinity } },
  { i2cAddresses: { u: 7 } },
  { i2cAddresses: { u: 120 } },
  { busFrequencyHz: -1 },
  { busCapacitancePf: NaN },
  { pinFunctions: { u: { D2: "invented" } } },
  { pinFunctions: { u: [] } },
  { loadCurrentsA: { u: { min: 2, max: 1, operatingCondition: "bad" } } },
  { loadCurrentsA: { u: { min: 0, max: 1, operatingCondition: "" } } },
  { highImpedanceInputs: { u: [2] } },
  { highImpedanceInputs: { u: "A0" } },
  { loadCurrentsA: { u: { min: 0, max: NaN, operatingCondition: "bad" } } },
])("rejects invalid conditions %#", (raw) =>
  expect(() => validateConditions(raw, basic)).toThrow(),
);
it("accepts bounded explicitly declared input conditions", () => {
  const c = {
    pinFunctions: { u: { A0: "adc" } },
    loadCurrentsA: { u: { min: 0, max: 0.1, operatingCondition: "Measured bounded test fixture" } },
    sourceLimitsA: { u: 1 },
    resistorPowerW: { u: 0.25 },
    busFrequencyHz: 100000,
    busCapacitancePf: 100,
    i2cAddresses: { u: 64 },
    highImpedanceInputs: { u: ["A0"] },
  };
  expect(validateConditions(c, basic)).toEqual(c);
  expect(validateConditions(undefined, basic)).toEqual({});
});
it("checks every same-strip and cross-strip pair independently of the validator expectations", () => {
  for (const model of scenarioModels.filter(
    (m) => m.id === "breadboard" || m.id === "breadboard-400",
  )) {
    const d = { parts: [part("bb", model.id)], wires: [] };
    const g = buildCircuitGraph(d, [model]);
    const definitions = model.definition.pins!;
    let checks = 0;
    for (let a = 0; a < model.pins.length; a++)
      for (let b = a + 1; b < model.pins.length; b++) {
        const expected =
          definitions[a].internalNet !== undefined &&
          definitions[a].internalNet === definitions[b].internalNet;
        if ((g.net("bb", a) === g.net("bb", b)) !== expected)
          throw Error("Breadboard pair mismatch");
        checks++;
      }
    expect(checks).toBe((model.pins.length * (model.pins.length - 1)) / 2);
  }
});
it("refuses unresolved models and canonical endpoints", () => {
  expect(() => buildCircuitGraph({ parts: [part("p", "missing")], wires: [] }, [])).toThrow();
  const d = graph(
    [part("b", "power-source"), part("u", "arduino-uno")],
    [["b", "PLUS", "u", "VIN"]],
  );
  d.wires[0].to.pinName = "wrong";
  expect(() => buildCircuitGraph(d, scenarioModels)).toThrow();
});

it("does not calculate an unloaded divider when another component loads its midpoint", () => {
  const s = generateScenarios().find((s) => s.id === "divider-9-1000-1000")!;
  const d = structuredClone(s.data);
  d.parts.push(part("load", "lcd-i2c"));
  const extra = graph(d.parts, [
    ["u", "A0", "load", "VCC"],
    ["load", "GND", "u", "GND1"],
  ]);
  d.wires.push(...extra.wires.map((w) => ({ ...w, id: "extra" + w.id })));
  const r = analyzeCircuit(d, scenarioModels, "en", {}, "", true, DEFAULT_KNOWLEDGE, s.conditions);
  expect(
    r.findings.some((f) => f.code === "DIVIDER" && f.reason.includes("Additional node loading")),
  ).toBe(true);
  expect(r.findings.some((f) => f.reason.includes("Ideal unloaded"))).toBe(false);
});
it("uses documented duplicated Mega header aliases without changing canonical pin identities", () => {
  const m = scenarioModels.find((m) => m.id === "arduino-mega")!;
  const g = buildCircuitGraph({ parts: [part("u", m.id)], wires: [] }, [m]);
  for (const [a, b] of [
    ["D20", "SDA"],
    ["D21", "SCL"],
    ["5V", "5V2"],
  ])
    expect(g.net("u", m.pins.find((p) => p.name === a)!.index)).toBe(
      g.net("u", m.pins.find((p) => p.name === b)!.index),
    );
});
it("does not mutate prototype state when a legal part ID is __proto__", () => {
  const data = graph(
    [part("__proto__", "arduino-uno"), part("b", "power-source", { voltage: 9 })],
    [
      ["b", "PLUS", "__proto__", "VIN"],
      ["b", "MINUS", "__proto__", "GND1"],
    ],
  );
  const conditions = validateConditions(
    JSON.parse('{"pinFunctions":{"__proto__":{"D2":"gpio-input"}}}'),
    data,
  );
  analyzeCircuit(data, scenarioModels, "en", {}, "", true, DEFAULT_KNOWLEDGE, conditions);
  expect(Object.prototype).not.toHaveProperty("D2");
});
it("distinguishes incomplete floating reference from a measured voltage violation", () => {
  const data = graph(
    [part("u", "arduino-uno"), part("b", "power-source", { voltage: 9 })],
    [["b", "PLUS", "u", "A0"]],
  );
  const r = analyzeCircuit(data, scenarioModels, "en");
  expect(r.findings.some((f) => f.code === "GROUND")).toBe(true);
  expect(r.findings.some((f) => f.code === "VOLTAGE")).toBe(false);
  expect(r.status).toBe("needs_information");
});
it("keeps every source-backed reference separately classified and resolves every named endpoint", () => {
  for (const ref of DEFAULT_KNOWLEDGE.referenceCircuits!) {
    expect(ref.physicalValidation).toBe(false);
    expect(ref.verificationStatus).toBe("source_checked_wiring_only");
    const data = graph(ref.parts, ref.connections);
    expect(() => analyzeCircuit(data, scenarioModels, "en")).not.toThrow();
  }
});

it("allows source-backed GPIO use of UART-capable pins only when explicitly selected", () => {
  const d = graph(
    [part("u", "arduino-uno"), part("v", "arduino-uno")],
    [
      ["u", "D0", "v", "D0"],
      ["u", "GND1", "v", "GND1"],
    ],
  );
  const r = analyzeCircuit(d, scenarioModels, "en", {}, "", true, DEFAULT_KNOWLEDGE, {
    pinFunctions: { u: { D0: "gpio-output" }, v: { D0: "gpio-output" } },
  });
  expect(r.findings.some((f) => f.code === "DIRECTION")).toBe(true);
});
it("does not infer I2C on A4 when ADC mode was explicitly declared", () => {
  const d = graph([part("u", "arduino-uno"), part("l", "lcd-i2c")], [["u", "A4", "l", "SCL"]]);
  const r = analyzeCircuit(d, scenarioModels, "en", {}, "", true, DEFAULT_KNOWLEDGE, {
    pinFunctions: { u: { A4: "adc" } },
  });
  expect(r.findings.some((f) => f.code === "I2C" || f.code === "BUS_CROSSED")).toBe(false);
});
it("rejects an unsupported hardware UART mapping instead of assuming software serial exists", () => {
  const d = graph(
    [part("u", "arduino-uno"), part("r", "resistor-10k", { resistance: 10000 })],
    [["u", "D2", "r", "P1"]],
  );
  const r = analyzeCircuit(d, scenarioModels, "en", {}, "", true, DEFAULT_KNOWLEDGE, {
    pinFunctions: { u: { D2: "uart-tx" } },
  });
  expect(r.findings.some((f) => f.code === "CAPABILITY")).toBe(true);
});

import {
  CIRCUIT_LIBRARY,
  composeRecipe,
  composeFeatures,
  retrieveCompositions,
  type CircuitRecipe,
} from "../../src/circuit-advisory/composition";
it("composes all supported patterns on each controller with canonical endpoints and explicit prerequisites", () => {
  const full = [
    "status",
    "button",
    "light",
    "setting",
    "temperature",
    "motion",
    "climate",
    "distance",
    "pressure",
    "orientation",
    "screen",
    "servo",
  ];
  for (const controller of [
    "arduino-uno",
    "arduino-nano",
    "arduino-mega",
    "esp32",
    "esp8266",
    "raspberry-pi-4",
  ]) {
    const features = controller.startsWith("arduino")
      ? full
      : ["status", "button", "motion", "pressure", "orientation", "screen"];
    const c = composeFeatures(controller, features, scenarioModels);
    expect(c.prerequisites.length).toBeGreaterThan(0);
    const conditions = validateConditions(c.conditions, c.data);
    const r = analyzeCircuit(
      c.data,
      scenarioModels,
      "en",
      {},
      "",
      true,
      DEFAULT_KNOWLEDGE,
      conditions,
    );
    expect(r.status).not.toBe("no_detected_issue");
    for (const w of c.data.wires)
      for (const e of [w.from, w.to]) {
        const p = c.data.parts.find((p) => p.id === e.partId)!;
        expect(scenarioModels.find((m) => m.id === p.type)!.pins[e.pin].name).toBe(e.pinName);
      }
    if (features.includes("servo")) {
      const servo = c.data.parts.find((p) => p.type === "sg90")!;
      expect(
        c.namedConnections.some(
          ([a, an, b, bn]) => a.includes("servo-supply") && b === servo.id && bn === "VCC",
        ),
      ).toBe(true);
    }
  }
});
it("keeps independent USB power positives separate in the complex dual-controller topology", () => {
  const recipe = CIRCUIT_LIBRARY.configurations.find((r) => "secondHub" in r)! as CircuitRecipe;
  const c = composeRecipe(recipe, scenarioModels);
  expect(c.data.parts.length).toBeGreaterThan(20);
  expect(c.namedConnections).toContainEqual(["a-controller", "D14", "b-controller", "D15"]);
  expect(c.namedConnections.some((e) => e[1] === "5V" && e[3] === "5V")).toBe(false);
});
it("refuses undefined patterns, resource ambiguity and unknown canonical mappings", () => {
  for (const [board, features] of [
    ["unknown", ["button"]],
    ["arduino-uno", ["button", "button"]],
    ["arduino-uno", ["imaginary"]],
    ["esp32", ["temperature"]],
  ] as [string, string[]][])
    expect(() => composeFeatures(board, features, scenarioModels)).toThrow();
  expect(() => composeFeatures("arduino-uno", ["status"], [])).toThrow(/Unresolved/);
  expect(() =>
    composeRecipe(
      {
        id: "bad",
        controller: "arduino-uno",
        features: [],
        secondHub: { controller: "arduino-uno", features: [] },
        classification: "rule_derived",
        purpose: "",
        evidenceIds: [],
        assumptions: [],
      },
      scenarioModels,
    ),
  ).toThrow(/Unsupported multi/);
});
it("retrieves only matching classified compositions and never upgrades them to verified circuits", () => {
  expect(retrieveCompositions(["not-a-model"])).toEqual([]);
  const rows = retrieveCompositions(["arduino-uno", "led-red", "push-button"]);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((r) => r.classification === "rule_derived")).toBe(true);
  expect(rows[0].features.length).toBe(2);
});
it("models declared USB power without inventing a VIN wire, and keeps source assumptions visible", () => {
  const c = composeFeatures("arduino-uno", ["button"], scenarioModels);
  const r = analyzeCircuit(
    c.data,
    scenarioModels,
    "en",
    {},
    "",
    true,
    DEFAULT_KNOWLEDGE,
    c.conditions,
  );
  expect(r.findings.some((f) => f.code === "POWER_PATH")).toBe(false);
  expect(r.findings.some((f) => f.code === "DECLARED_BUDGET")).toBe(true);
  expect(c.namedConnections.some((e) => e.includes("VIN"))).toBe(false);
});
it("rejects malformed USB declarations and unbound variant parameters", () => {
  const data = graph([part("u", "arduino-uno"), part("r", "resistor-220")], []);
  for (const x of [
    null,
    [],
    { entry: "VIN", voltageV: 5, currentLimitA: 0.5, operatingCondition: "test" },
    { entry: "usb", voltageV: 9, currentLimitA: 0.5, operatingCondition: "test" },
    { entry: "usb", voltageV: 5, currentLimitA: 0, operatingCondition: "test" },
    { entry: "usb", voltageV: 5, currentLimitA: Infinity, operatingCondition: "test" },
    { entry: "usb", voltageV: 5, currentLimitA: 1, operatingCondition: "" },
    { entry: "usb", voltageV: 5, currentLimitA: 1, operatingCondition: "test", surprise: true },
  ])
    expect(() => validateConditions({ externalBoardPower: { u: x } }, data)).toThrow();
  expect(() =>
    validateConditions(
      {
        externalBoardPower: {
          r: { entry: "usb", voltageV: 5, currentLimitA: 0.5, operatingCondition: "test" },
        },
      },
      data,
    ),
  ).toThrow();
  expect(() => validateConditions({ componentVariants: { u: 42 } }, data)).toThrow();
  expect(() => validateConditions({ componentVariants: { u: "../unknown" } }, data)).toThrow();
});

it("validates explicit generic module parameters without treating unknown variants as safe", () => {
  const d = graph(
    [part("b", "power-source", { voltage: 9 }), part("s", "soil")],
    [
      ["b", "PLUS", "s", "VCC"],
      ["b", "MINUS", "s", "GND"],
    ],
  );
  const c = validateConditions(
    {
      componentParameters: {
        s: {
          source: "Declared module label; exact manufacturer not attested",
          supplyMinV: 3.3,
          supplyMaxV: 5,
          powerInputPins: ["VCC"],
          inputCurrentMaxA: 0.01,
        },
      },
    },
    d,
  );
  const r = analyzeCircuit(d, scenarioModels, "en", {}, "", true, DEFAULT_KNOWLEDGE, c);
  expect(r.findings.some((f) => f.code === "VOLTAGE" && f.reason.includes("declared"))).toBe(true);
  expect(r.findings.some((f) => f.code === "MODEL")).toBe(true);
  for (const p of [
    { source: "" },
    { source: "label", supplyMinV: 5, supplyMaxV: 3 },
    { source: "label", supplyMaxV: Infinity },
    { source: "label", surprise: 1 },
    { source: "label", powerInputPins: [42] },
  ])
    expect(() => validateConditions({ componentParameters: { s: p } }, d)).toThrow();
  const floating = graph(d.parts, [["b", "PLUS", "s", "VCC"]]);
  const f = analyzeCircuit(floating, scenarioModels, "en", {}, "", true, DEFAULT_KNOWLEDGE, c);
  expect(f.findings.some((x) => x.code === "VOLTAGE")).toBe(false);
  expect(() =>
    analyzeCircuit(d, scenarioModels, "en", {}, "", true, DEFAULT_KNOWLEDGE, {
      componentParameters: { s: { source: "bad map", powerInputPins: ["missing"] } },
    }),
  ).toThrow();
});
