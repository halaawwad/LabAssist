// Generated test cases only. Never imported as reference circuits or verified hardware facts.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ArchiveData } from "../../../shared/contracts/circuits";
import type { PinRoles } from "../../../shared/contracts/circuit-advisory";
import type { AnalysisConditions } from "../src/circuit-advisory/conditions";
import type { Model } from "../src/circuit-advisory/engine";
const catalog = JSON.parse(
  readFileSync(resolve(__dirname, "../../../mobile/assets/data/hardware.json"), "utf8"),
);
export const scenarioModels: Model[] = catalog.models.map((m: any) => ({
  id: m.id,
  version: 1,
  definition: m,
  pins: m.pins.map((p: any, index: number) => ({
    index,
    name: p.name,
    kind: p.kind,
    direction: p.dir,
    connector: "header",
    voltage: p.voltage,
  })),
}));
export type Scenario = {
  id: string;
  category: "positive" | "negative" | "boundary" | "incomplete" | "multi-component";
  data: ArchiveData;
  conditions: AnalysisConditions;
  roles: PinRoles;
  required: string[];
  forbidden: string[];
  rule: string;
};
export const part = (id: string, type: string, properties: Record<string, unknown> = {}) => ({
  id,
  type,
  modelVersion: 1,
  x: 0,
  z: 0,
  rot: 0,
  ...properties,
});
export function graph(parts: ArchiveData["parts"], edges: string[][]): ArchiveData {
  const endpoint = (id: string, name: string) => {
    const p = parts.find((p) => p.id === id);
    const pin = scenarioModels.find((m) => m.id === p?.type)?.pins.find((p) => p.name === name);
    if (!pin) throw Error("Unknown generated endpoint " + id + ":" + name);
    return { partId: id, pin: pin.index, pinName: name };
  };
  return {
    parts,
    wires: edges.map(([a, an, b, bn], i) => ({
      id: "w" + i,
      from: endpoint(a, an),
      to: endpoint(b, bn),
      type: "power",
      gauge: 22,
      color: "#526443",
    })),
  };
}
export function generateScenarios(): Scenario[] {
  const all: Scenario[] = [];
  const add = (
    id: string,
    category: Scenario["category"],
    data: ArchiveData,
    required: string[],
    forbidden: string[],
    rule: string,
    conditions: AnalysisConditions = {},
    roles: PinRoles = {},
  ) => all.push({ id, category, data, conditions, roles, required, forbidden, rule });
  const uno = () => [part("u", "arduino-uno"), part("b", "power-source", { voltage: 9 })];
  const power = [
    ["b", "PLUS", "u", "VIN"],
    ["b", "MINUS", "u", "GND1"],
  ];
  for (const voltage of [0, 6.999999, 7, 7.000001, 9, 11.999999, 12, 12.000001, 20, 30, 31]) {
    const ps = uno();
    ps[1] = part("b", "power-source", { voltage });
    add(
      "vin-" + voltage,
      "boundary",
      graph(ps, power),
      voltage > 0 && (voltage < 7 || voltage > 12) ? ["VOLTAGE"] : [],
      voltage >= 7 && voltage <= 12 ? ["VOLTAGE"] : [],
      "Recommended VIN range",
    );
  }
  for (const m of ["arduino-uno", "arduino-nano", "arduino-mega"]) {
    const model = scenarioModels.find((x) => x.id === m)!;
    const gpio = model.pins.filter((p) => /^D\d+$|^A\d+$/.test(p.name));
    for (const pin of gpio) {
      const adc = pin.name.startsWith("A");
      const pwm =
        m === "arduino-mega"
          ? [
              "D2",
              "D3",
              "D4",
              "D5",
              "D6",
              "D7",
              "D8",
              "D9",
              "D10",
              "D11",
              "D12",
              "D13",
              "D44",
              "D45",
              "D46",
            ].includes(pin.name)
          : ["D3", "D5", "D6", "D9", "D10", "D11"].includes(pin.name);
      const ps = [
          part("u", m),
          part("b", "power-source", { voltage: 9 }),
          part("r", "resistor-10k", { resistance: 10000 }),
        ],
        data = graph(ps, [
          ["b", "PLUS", "u", "VIN"],
          ["b", "MINUS", "u", "GND1"],
          ["u", pin.name, "r", "P1"],
          ["r", "P2", "u", "GND1"],
        ]);
      for (const [fn, valid] of [
        ["adc", adc],
        ["pwm", pwm],
      ] as const)
        add(
          m + "-" + pin.name + "-" + fn,
          valid ? "positive" : "negative",
          data,
          valid ? [] : ["CAPABILITY"],
          valid ? ["CAPABILITY"] : [],
          "Documented pin capabilities",
          { pinFunctions: { u: { [pin.name]: fn } } },
        );
    }
  }
  for (const pin of scenarioModels
    .find((m) => m.id === "arduino-uno")!
    .pins.filter((p) => /^D\d+$|^A\d+$/.test(p.name))) {
    const ps = uno();
    add(
      "gpio-9v-" + pin.name,
      "negative",
      graph(ps, [["b", "PLUS", "u", pin.name], power[1]]),
      ["VOLTAGE"],
      [],
      "Power input rating never transfers to GPIO",
    );
  }
  for (const board of ["breadboard", "breadboard-400"]) {
    const max = board === "breadboard" ? 63 : 30;
    for (let column = 1; column <= max; column++)
      for (const same of [true, false]) {
        const ps = [...uno(), part("bb", board)];
        add(
          board + "-strip-" + column + "-" + same,
          same ? "negative" : "positive",
          graph(ps, [
            ["b", "PLUS", "bb", "A" + column],
            ["b", "MINUS", "bb", (same ? "E" : "F") + column],
          ]),
          same ? ["SHORT_SOURCE"] : [],
          same ? [] : ["SHORT_SOURCE"],
          "Physical-model strip connectivity",
        );
      }
  }
  for (const enabled of [true, false, undefined]) {
    const ps = [...uno(), part("s", "power-switch", enabled === undefined ? {} : { enabled })];
    add(
      "conditional-contact-" + enabled,
      enabled === undefined ? "incomplete" : enabled ? "negative" : "positive",
      graph(ps, [
        ["b", "PLUS", "s", "IN"],
        ["s", "OUT", "b", "MINUS"],
      ]),
      enabled === undefined ? ["CONDITIONAL_SHORT"] : enabled ? ["SHORT_SOURCE"] : [],
      enabled === false ? ["SHORT_SOURCE", "CONDITIONAL_SHORT"] : [],
      "Conditional contact closure",
    );
  }
  for (const v of [3.3, 5, 9, 12])
    for (const resistance of [1, 10, 220, 1000, 10000])
      for (const factor of [0.9, 1, 1.1]) {
        const pwr = (v * v) / resistance;
        const data = graph(
          [
            part("b", "power-source", { voltage: v }),
            part("r", "resistor-variable", { resistance }),
          ],
          [
            ["b", "PLUS", "r", "P1"],
            ["r", "P2", "b", "MINUS"],
          ],
        );
        add(
          "resistor-" + v + "-" + resistance + "-" + factor,
          "boundary",
          data,
          factor < 1 ? ["RESISTOR_POWER"] : [],
          factor >= 1 ? ["RESISTOR_POWER"] : [],
          "Supported ideal resistive dissipation",
          { resistorPowerW: { r: pwr * factor } },
        );
      }
  for (const [limit, current] of [
    [0.1, 0.099999],
    [0.1, 0.1],
    [0.1, 0.100001],
    [0.5, 0.1],
    [0.5, 0.6],
  ])
    add(
      "budget-" + limit + "-" + current,
      "boundary",
      graph(uno(), power),
      current > limit ? ["POWER_BUDGET"] : ["DECLARED_BUDGET"],
      current <= limit ? ["POWER_BUDGET"] : [],
      "Bounded declared source current",
      {
        sourceLimitsA: { b: limit },
        loadCurrentsA: {
          u: {
            min: current,
            max: current,
            operatingCondition:
              "Synthetic bounded input-current assumption, not a verified hardware rating",
          },
        },
      },
    );
  const bus = (resistance?: number) => {
    const ps = [...uno(), part("l", "lcd-i2c"), part("l2", "lcd-i2c")];
    const edges = [
      ...power,
      ["u", "5V", "l", "VCC"],
      ["u", "GND2", "l", "GND"],
      ["u", "5V", "l2", "VCC"],
      ["u", "GND2", "l2", "GND"],
      ["u", "A4", "l", "SDA"],
      ["l", "SDA", "l2", "SDA"],
      ["u", "A5", "l", "SCL"],
      ["l", "SCL", "l2", "SCL"],
    ];
    if (resistance) {
      ps.push(
        part("rp1", "resistor-variable", { resistance }),
        part("rp2", "resistor-variable", { resistance }),
      );
      edges.push(
        ["u", "5V", "rp1", "P1"],
        ["rp1", "P2", "l", "SDA"],
        ["u", "5V", "rp2", "P1"],
        ["rp2", "P2", "l", "SCL"],
      );
    }
    return graph(ps, edges);
  };
  add(
    "i2c-unknown-pullups",
    "incomplete",
    bus(),
    ["I2C_PULLUP", "I2C_ADDRESS"],
    [],
    "Shared I2C proof obligations",
  );
  add(
    "i2c-duplicate-address",
    "negative",
    bus(4700),
    ["I2C_ADDRESS"],
    [],
    "Duplicate target address",
    { i2cAddresses: { l: 64, l2: 64 } },
  );
  add(
    "i2c-distinct-address",
    "positive",
    bus(4700),
    [],
    ["I2C_ADDRESS"],
    "Distinct target addresses",
    { i2cAddresses: { l: 64, l2: 65 } },
  );
  for (const resistance of [2200, 4700])
    for (const cap of [50, 100, 400])
      for (const hz of [100000, 400000, 1000000, 3400000]) {
        const rise = 0.8473 * resistance * cap * 0.001,
          max = hz <= 100000 ? 1000 : hz <= 400000 ? 300 : hz <= 1000000 ? 120 : null;
        add(
          "i2c-rc-" + resistance + "-" + cap + "-" + hz,
          max === null ? "incomplete" : "boundary",
          bus(resistance),
          max === null || rise > max ? ["I2C_TIMING"] : [],
          max !== null && rise <= max ? ["I2C_TIMING"] : [],
          "Supported RC rise-time envelope",
          { busFrequencyHz: hz, busCapacitancePf: cap, i2cAddresses: { l: 64, l2: 65 } },
        );
      }
  add(
    "spi-mismatched-net",
    "negative",
    graph(uno(), [...power, ["u", "D13", "u", "D11"]]),
    ["SPI_ROLE"],
    [],
    "SPI net roles",
  );
  add(
    "uart-rx-only",
    "incomplete",
    graph(
      [...uno(), part("v", "arduino-uno")],
      [...power, ["u", "D0", "v", "D0"], ["u", "GND2", "v", "GND1"]],
    ),
    ["UART_NO_DRIVER"],
    [],
    "UART receive-only net",
  );
  add(
    "motor-via-strip",
    "negative",
    graph(
      [...uno(), part("bb", "breadboard-400"), part("motor", "dc-motor")],
      [...power, ["u", "D5", "bb", "A1"], ["bb", "E1", "motor", "M1"]],
    ),
    ["LOAD"],
    [],
    "GPIO motor path through internal strip",
  );
  for (const voltage of [5, 9, 12, 24])
    for (const top of [1000, 10000])
      for (const bottom of [1000, 10000]) {
        const ps = [
            part("u", "arduino-uno"),
            part("b", "power-source", { voltage }),
            part("r1", "resistor-variable", { resistance: top }),
            part("r2", "resistor-variable", { resistance: bottom }),
          ],
          vout = (voltage * bottom) / (top + bottom);
        add(
          "divider-" + voltage + "-" + top + "-" + bottom,
          "multi-component",
          graph(ps, [
            ["b", "PLUS", "r1", "P1"],
            ["r1", "P2", "u", "A0"],
            ["u", "A0", "r2", "P1"],
            ["r2", "P2", "b", "MINUS"],
            ["b", "MINUS", "u", "GND1"],
          ]),
          vout > 5 ? ["ADC_RANGE"] : ["DIVIDER"],
          vout <= 5 ? ["ADC_RANGE"] : [],
          "High-impedance two-resistor divider",
          { highImpedanceInputs: { u: ["A0"] } },
        );
      }
  for (const model of scenarioModels)
    add(
      "missing-data-" + model.id,
      "incomplete",
      { parts: [part("p", model.id)], wires: [] },
      ["INCOMPLETE"],
      [],
      "Every catalog component has an explicit incomplete case",
    );
  return all;
}
