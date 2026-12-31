import { isWiringGuidance } from "../../../../shared/circuits/diagnostic-status";
import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import { it, expect } from "vitest";
import cases from "./fixtures/wiring-atlas-remediation.json";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "../lib/lab/catalog";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const expected = {
  "C03-B": "FIRMWARE_CONDITION",
  "C13-B": "FLEXIBLE_BUS",
  "C15-C": "FIRMWARE_CONDITION",
  "C21-A": "INPUT_FLOATING",
  "C26-C": "DRIVER_CONDITION",
  "C33-B": "LCD_READ_CONDITION",
  "C34-B": "FLEXIBLE_BUS",
  "C50-C": "FIRMWARE_CONDITION",
  "C51-C": "FLEXIBLE_BUS",
  "C52-C": "FIRMWARE_CONDITION",
  "I06-1": "FLEXIBLE_BUS",
  "I06-4": "FLEXIBLE_BUS",
  "I08-2": "FIRMWARE_CONDITION",
};
it.each(Object.entries(expected))(
  "%s unknown firmware stays conditional; configured original rule still works",
  (id, conditional) => {
    const c = cases.find((x) => x.id === id)!;
    const automatic = structuredClone(c.conditions) as TestConditions;
    for (const k of [
      "pinFunctions",
      "firmwareLibraries",
      "interfaceModes",
      "highImpedanceInputs",
      "i2cAddresses",
      "inputPullups",
      "uartBaud",
      "driverOutputStates",
    ])
      delete automatic[k as keyof TestConditions];
    const run = (conditions: TestConditions) =>
      analyzeCircuit(
        c.data as TestData,
        models,
        "en",
        {},
        "",
        false,
        DEFAULT_KNOWLEDGE,
        conditions,
      );
    const inferred = run(automatic);
    expect(inferred.findings.some((f) => f.code === conditional && f.severity !== "error")).toBe(
      true,
    );
    expect(inferred.findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(inferred.status).toBe(
      inferred.findings.some((f) => !isWiringGuidance(f))
        ? "needs_information"
        : "no_detected_issue",
    );
    const explicit = run(c.conditions as TestConditions);
    const flat = explicit.findings.flatMap((f) => [f, ...(f.relatedConsequences ?? [])]);
    if (c.checks.codes?.length)
      expect(
        flat.some(
          (f) =>
            (c.checks.codes as string[]).includes(f.code) &&
            (!c.checks.severity || f.severity === c.checks.severity),
        ),
      ).toBe(true);
    for (const value of c.checks.contains ?? [])
      expect(JSON.stringify(explicit.findings)).toContain(value);
  },
);

it.each(["C03-B", "I08-2"])(
  "%s PWM alternatives remain candidates,not approved corrections",
  (id) => {
    const c = cases.find((x) => x.id === id)!;
    const conditions: TestConditions = { virtualProfiles: true };
    const r = analyzeCircuit(
      c.data as TestData,
      models,
      "en",
      {},
      "",
      false,
      DEFAULT_KNOWLEDGE,
      conditions,
    );
    const f = r.findings.find(
      (f) => f.code === "FIRMWARE_CONDITION" && f.reason.includes("no documented hardware PWM"),
    );
    expect(f).toBeDefined();
    expect(f!.reason).toContain("allocation and resource revalidation");
    expect(f!.corrections).toEqual([]);
    expect(f!.severity).toBe("information");
  },
);
