import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import { it, expect } from "vitest";
import fs from "node:fs";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE as k } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "../lib/lab/catalog";
import historical from "./fixtures/wiring-atlas-remediation.json";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const p = (id: string, type: string, extra: Partial<TestData["parts"][number]> = {}) => ({
  id,
  type,
  x: 0,
  z: 0,
  rot: 0,
  ...extra,
});
const w = (parts: TestData["parts"], a: string, ap: string, b: string, bp: string) => {
  const endpoint = (id: string, name: string) => {
    const part = parts.find((p) => p.id === id)!,
      pin = models.find((m) => m.id === part.type)!.pins.find((p) => p.name === name)!;
    if (!pin) throw Error(part.type + ":" + name);
    return { partId: id, pin: pin.index };
  };
  return {
    id: [a, ap, b, bp].join(":"),
    from: endpoint(a, ap),
    to: endpoint(b, bp),
    color: "#8750ab",
  };
};
const receipt: {
  id: string;
  data: TestData;
  conditions?: TestConditions;
  [key: string]: unknown;
}[] = [];
const run = (
  id: string,
  data: TestData,
  c: TestConditions,
  expected: string,
  missing: string[] = [],
) => {
  const r = analyzeCircuit(data, models, "en", {}, "", false, k, { virtualProfiles: true, ...c }),
    all = r.findings.flatMap((f) => [f, ...(f.relatedConsequences ?? [])]);
  expect(
    all.some((f) => f.code === expected),
    id + " expected " + expected + " actual " + all.map((f) => f.code).join(","),
  ).toBe(true);
  for (const code of missing) expect(all.some((f) => f.code === code)).toBe(false);
  receipt.push({
    id,
    classification: "separate_engineering_corrected_case_not_historical_replacement",
    data: structuredClone(data),
    conditions: structuredClone(c),
    expected,
    findings: r.findings,
    status: r.status,
    sources: [...new Set(r.findings.flatMap((f) => f.evidenceIds))],
    rule: "Actual local graph rules; declared current intervals are synthetic acceptance parameters,not manufacturer measurements",
  });
  return r;
};
const load = (max: number) => ({
  state: "continuous" as const,
  continuous: { min: max * 0.8, max },
  operatingCondition:
    "Synthetic declared load interval at the selected source voltage; not a manufacturer or physical test claim",
});
for (const [group, type, positive, negative, voltage] of [
  ["C17-A/C17-C", "mq2", "VCC", "GND", 5],
  ["C31-A/C31-B", "relay-8", "JD_VCC", "GND", 5],
  ["C54-A/C54-C", "water-pump", "PLUS", "MINUS", 5],
  ["I02-A/I02-1", "sg90", "VCC", "GND", 5],
] as const) {
  it(group + ": same graph,explicitly different bounded demand/capacity", () => {
    const parts = [p("s", "power-source", { voltage }), p("dut", type)],
      data = {
        parts,
        wires: [w(parts, "s", "PLUS", "dut", positive), w(parts, "s", "MINUS", "dut", negative)],
      };
    const c: TestConditions = {
      currentProfilesA: { dut: load(0.2) },
      sourceCapacitiesA: { s: { continuous: 1 } },
    };
    let faultConditions: TestConditions = { ...c, sourceCapacitiesA: { s: { continuous: 0.1 } } };
    if (type === "relay-8") {
      parts[1]!.moduleSettings = { relaySupplyJumper: true };
      const relayChannels = Object.fromEntries(
        Array.from({ length: 8 }, (_, i) => [
          "IN" + (i + 1),
          { active: i === 0, current: { min: 0.08, max: 0.1 } },
        ]),
      );
      c.currentProfilesA!["dut"]! = {
        state: "continuous",
        continuous: { min: 0.01, max: 0.02 },
        relayChannels,
        operatingCondition:
          "Synthetic declared board-only baseline and per-coil bounds,not manufacturer values",
      };
      c.sourceCapacitiesA!["s"]! = { continuous: 0.5 };
      faultConditions = {
        ...c,
        currentProfilesA: {
          dut: {
            ...c.currentProfilesA!["dut"]!,
            relayChannels: Object.fromEntries(
              Object.entries(relayChannels).map(([key, v]) => [key, { ...v, active: true }]),
            ),
          },
        },
      };
    }
    if (group === "I02-A/I02-1") {
      parts.push(p("heavy", "mg995"));
      data.wires.push(
        w(parts, "s", "PLUS", "heavy", "VCC"),
        w(parts, "s", "MINUS", "heavy", "GND"),
      );
      c.currentProfilesA!["heavy"]! = load(0.3);
      faultConditions = { ...c, sourceCapacitiesA: { s: { continuous: 0.2 } } };
    }
    run(group + "-capacity-supported", data, c, "DECLARED_BUDGET", ["POWER_BUDGET"]);
    const fault = run(group + "-capacity-exceeded", data, faultConditions, "POWER_BUDGET");
    expect(fault.findings.some((f) => f.code === "POWER_BUDGET" && f.severity === "error")).toBe(
      true,
    );
  });
}
it("CropBot independent multi-load graph sums bounded currents and preserves unrelated uncertainty", () => {
  const parts = [
      p("s", "power-source", { voltage: 5 }),
      p("servo", "sg90"),
      p("gas", "mq2"),
      p("pump", "water-pump"),
    ],
    wires = parts
      .slice(1)
      .flatMap((x) => [
        w(parts, "s", "PLUS", x.id, x.type === "water-pump" ? "PLUS" : "VCC"),
        w(parts, "s", "MINUS", x.id, x.type === "water-pump" ? "MINUS" : "GND"),
      ]);
  const data = { parts, wires },
    currentProfilesA = { servo: load(0.2), gas: load(0.1), pump: load(0.3) };
  const a = run(
    "CropBot-mixed-within-capacity",
    data,
    { currentProfilesA, sourceCapacitiesA: { s: { continuous: 1 } } },
    "DECLARED_BUDGET",
  );
  const b = run(
    "CropBot-mixed-proven-overload",
    data,
    { currentProfilesA, sourceCapacitiesA: { s: { continuous: 0.4 } } },
    "POWER_BUDGET",
  );
  expect(
    b.findings.some(
      (f) => f.code === "POWER_BUDGET" && f.severity === "error" && f.reason.includes("0.48"),
    ),
  ).toBe(true);
  expect(a.status).not.toBe("no_detected_issue");
});
it("C47-A/C47-C: real regulator jumper inputs produce distinct backfeed outcomes", () => {
  const x = structuredClone(historical.find((c) => c.id === "C47-A")!) as unknown as {
    data: TestData;
    conditions: TestConditions;
  };
  for (const state of [false, true]) {
    x.data.parts.find((p) => p.id === "dut")!.moduleSettings = { regulatorEnabled: state };
    const r = analyzeCircuit(x.data, models, "en", {}, "", false, k, x.conditions);
    expect(r.findings.some((f) => f.code === "MODULE_BACKFEED")).toBe(state);
    receipt.push({
      id: "C47-corrected-jumper-" + state,
      data: structuredClone(x.data),
      conditions: structuredClone(x.conditions),
      findings: r.findings,
      justification:
        "Selected module regulator topology,explicit jumper state; no state inferred from case name",
    });
  }
});
it("C48-A/C48-B: include the approved physical winding pairs and a genuinely crossed bridge", () => {
  const parts = [p("driver", "tb6600"), p("motor", "soyo-sy42sth38-1684a")];
  for (const crossed of [false, true]) {
    const data = {
      parts,
      wires: [
        w(parts, "motor", "A_PLUS", "driver", "A+"),
        w(parts, "motor", "A_MINUS", "driver", crossed ? "B-" : "A-"),
        w(parts, "motor", "B_PLUS", "driver", "B+"),
        w(parts, "motor", "B_MINUS", "driver", crossed ? "A-" : "B-"),
      ],
    };
    const r = analyzeCircuit(data, models, "en", {}, "", false, k, { virtualProfiles: true });
    expect(r.findings.some((f) => f.code === "BIPOLAR_PHASE_PAIR")).toBe(crossed);
    receipt.push({
      id: "C48-corrected-coil-" + crossed,
      data,
      findings: r.findings,
      justification:
        "SOYO drawing060038079 winding pairs; actual motor and all four phase connections are present",
    });
  }
});
it("C49-A/C49-D: distinguish the actual sink-output topology from a positive source on that output", () => {
  const x = structuredClone(historical.find((c) => c.id === "C49-A")!) as unknown as {
    data: TestData;
    conditions: TestConditions;
  };
  run("C49-intended-sink-topology", x.data, x.conditions, "MODULE_TOPOLOGY", [
    "MODULE_OUTPUT_SOURCE",
  ]);
  x.data.wires.push(w(x.data.parts, "s", "PLUS", "dut", "OUT1"));
  run("C49-positive-fed-sink-output", x.data, x.conditions, "MODULE_OUTPUT_SOURCE");
});
it("C28-A/C28-D: explicit documented voltage variants,not an invented low-current buzzer", () => {
  const parts = [p("s", "power-source", { voltage: 3 }), p("dut", "buzzer")],
    data = {
      parts,
      wires: [w(parts, "s", "PLUS", "dut", "PLUS"), w(parts, "s", "MINUS", "dut", "MINUS")],
    };
  run(
    "C28-documented-3V-buzzer-at3V",
    data,
    { componentVariants: { dut: "samesky-cmi1295ic0385t" } },
    "DOCUMENTED_SUPPLY",
    ["VOLTAGE"],
  );
  run(
    "C28-documented-5V-buzzer-at3V",
    data,
    { componentVariants: { dut: "samesky-cmi1295-0585t-v103" } },
    "VOLTAGE",
  );
});
it("C52-A/C52-D: UART mapping and actual baud are separate known conditions", () => {
  const x = structuredClone(historical.find((c) => c.id === "C52-A")!) as unknown as {
    data: TestData;
    conditions: TestConditions;
  };
  run(
    "C52-explicit-matched-baud",
    x.data,
    { ...x.conditions, uartBaud: { u: 9600, dut: 9600 } },
    "UART_CONFIGURATION_MATCH",
    ["UART_BAUD"],
  );
  run(
    "C52-explicit-different-baud",
    x.data,
    { ...x.conditions, uartBaud: { u: 9600, dut: 115200 } },
    "UART_BAUD",
  );
});
it("C27 and C50 dynamic expectations remain explicitly outside static observations", () => {
  for (const id of ["C27-A", "C27-D", "C50-A", "C50-D"]) {
    const x = structuredClone(historical.find((c) => c.id === id)!) as unknown as {
        data: TestData;
        conditions: TestConditions;
      },
      r = analyzeCircuit(x.data, models, "en", {}, "", false, k, x.conditions);
    expect(r.status).not.toBe("no_detected_issue");
    receipt.push({
      id: id + "-dynamic-boundary",
      data: x.data,
      findings: r.findings,
      classification: "unsupported_dynamic_behavior_or_unknown_operating_event",
      notClaimed:
        "No phase-sequence execution,rotation,reset event or running firmware inferred from these wires",
    });
  }
});
it("writes distinct corrected-scope execution receipts without touching the original fixtures", () => {
  fs.mkdirSync("../../docs/acceptance/wiring-final-acceptance", { recursive: true });
  fs.writeFileSync(
    "../../docs/acceptance/wiring-final-acceptance/engineering-corrected-v32.json",
    JSON.stringify({ historicalInputsUnmodified: true, rows: receipt }, null, 2),
  );
  expect(receipt.length).toBeGreaterThan(20);
  const jumpers = receipt.filter((r) => r.id.startsWith("C47-corrected"));
  expect(
    jumpers.map((r) => r.data.parts.find((p) => p.id === "dut")!.moduleSettings!.regulatorEnabled),
  ).toEqual([false, true]);
  const sink = receipt.filter((r) => r.id.startsWith("C49-"));
  expect(sink[1]!.data.wires.length).toBe(sink[0]!.data.wires.length + 1);
  const relay = receipt.filter((r) => r.id.startsWith("C31-A/C31-B"));
  expect(
    relay.map(
      (r) =>
        Object.values(r.conditions!.currentProfilesA!["dut"]!.relayChannels!).filter(
          (c) => c.active,
        ).length,
    ),
  ).toEqual([1, 8]);
});
