import { it, expect } from "vitest";
import cases from "./fixtures/wiring-atlas-remediation.json";
import conditional from "./fixtures/automatic-conditional-oracles.v32.json";
import gaps from "../../../../backend/api/test/fixtures/remaining-electrical-inputs.v32.json";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import {
  isOperatingGuidance,
  isWiringGuidance,
} from "../../../../shared/circuits/diagnostic-status";
import { CATALOG_MAP } from "../lib/lab/catalog";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
type Conditions = NonNullable<Parameters<typeof analyzeCircuit>[7]>;
const run = (
  data: (typeof cases)[number]["data"],
  conditions: Conditions = { virtualProfiles: true },
) =>
  analyzeCircuit(
    data as Parameters<typeof analyzeCircuit>[0],
    models,
    "en",
    {},
    "",
    false,
    DEFAULT_KNOWLEDGE,
    conditions,
  );
it.each([...conditional.rows.map((r) => r.id), ...gaps.rows.map((r) => r.id)])(
  "%s separates operating notes from unresolved electrical inputs",
  (id) => {
    const c = cases.find((c) => c.id === id)!,
      conditions: Conditions = structuredClone(c.conditions) as Conditions;
    if (conditional.rows.some((r) => r.id === id))
      for (const key of [
        "pinFunctions",
        "firmwareLibraries",
        "interfaceModes",
        "highImpedanceInputs",
        "i2cAddresses",
        "inputPullups",
        "uartBaud",
        "driverOutputStates",
      ])
        delete conditions[key as keyof Conditions];
    const r = run(c.data, conditions);
    for (const f of r.findings.filter((f) => isOperatingGuidance(f.code)))
      expect(f.severity).toBe("information");
    expect(r.status).toBe(
      r.findings.some((f) => f.severity === "error")
        ? "issues_found"
        : r.findings.some((f) => !isWiringGuidance(f))
          ? "needs_information"
          : "no_detected_issue",
    );
    if (gaps.rows.some((g) => g.id === id))
      expect(r.findings.some((f) => !isWiringGuidance(f))).toBe(true);
  },
);
it.each(["C12-B", "C24-B", "C24-C"])(
  "%s still reports a real electrical fault automatically",
  (id) => {
    const c = cases.find((c) => c.id === id)!;
    expect(
      run(c.data).findings.some(
        (f) => f.severity === "error" && (c.checks.codes as string[]).includes(f.code),
      ),
    ).toBe(true);
  },
);
it("never treats an error or electrical uncertainty as an operating note", () => {
  expect(isWiringGuidance({ code: "FIRMWARE_CONDITION", severity: "error" })).toBe(false);
  for (const code of [
    "POWER_BUDGET",
    "MODEL",
    "MODULE_LOAD_GAP",
    "GPIO_POWER",
    "INPUT_FLOATING",
    "DRIVER_CONDITION",
    "LCD_READ_CONDITION",
    "GROUND",
  ])
    expect(isWiringGuidance({ code, severity: "information" })).toBe(false);
});
