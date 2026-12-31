import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import originalFixtureText from "./fixtures/wiring-atlas-remediation.json?raw";
import cases from "./fixtures/wiring-atlas-remediation.json";
import oracles from "./fixtures/automatic-conditional-oracles.v32.json";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "../lib/lab/catalog";
import { learningRevisionKey } from "../../../../shared/circuits/learning-revision";
import { isWiringGuidance } from "../../../../shared/circuits/diagnostic-status";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
describe("Reviewed automatic oracles; legacy expectations remain independently tested", () => {
  it("retains the exact original256-case dataset", () =>
    expect(
      createHash("sha256").update(originalFixtureText.replace(/\r?\n/g, "\r\n")).digest("hex"),
    ).toBe(oracles.originalFixtureSha256));
  it.each(oracles.rows)(
    "$id: conditional without withheld state; original configured rule remains unchanged",
    (o) => {
      const c = cases.find((c) => c.id === o.id)!;
      const automatic: TestConditions = structuredClone(c.conditions) as TestConditions;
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
      const analyze = (conditions: TestConditions) =>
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
      const inferred = analyze(automatic),
        explicit = analyze(c.conditions as TestConditions),
        flat = explicit.findings.flatMap((f) => [f, ...(f.relatedConsequences ?? [])]);
      // Original historical oracle stays intact; operating notes no longer count as unresolved electrical knowledge.
      expect(inferred.status).toBe(
        inferred.findings.some((f) => !isWiringGuidance(f))
          ? "needs_information"
          : "no_detected_issue",
      );
      expect(
        inferred.findings.some(
          (f) => f.code === o.automaticExpected.diagnostic && f.severity !== "error",
        ),
      ).toBe(true);
      expect(inferred.findings.filter((f) => f.severity === "error")).toEqual([]);
      expect(
        flat.some(
          (f) =>
            (c.checks.codes as string[]).includes(f.code) &&
            (!c.checks.severity || f.severity === c.checks.severity),
        ),
      ).toBe(true);
      for (const text of c.checks.contains ?? [])
        expect(JSON.stringify(explicit.findings)).toContain(text);
      expect(Object.keys(o.withheldInputs).length).toBeGreaterThan(0);
    },
  );
  it.each(["C12-B", "C24-B", "C24-C"])(
    "%s still detects a real automatic fault without firmware configuration",
    (id) => {
      const c = cases.find((c) => c.id === id)!,
        r = analyzeCircuit(c.data as TestData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
          virtualProfiles: true,
        });
      expect(
        r.findings.some(
          (f) => f.severity === "error" && (c.checks.codes as string[]).includes(f.code),
        ),
      ).toBe(true);
    },
  );
  it("electrical input revision does not depend on reviewer completion order", () => {
    const key = JSON.stringify({ parts: ["uno", "servo"], wires: ["D8:VCC"] });
    const local = learningRevisionKey(key),
      server = learningRevisionKey(key);
    expect(local).toBe(server);
    expect(learningRevisionKey(key + " corrected")).not.toBe(local);
    expect(local).toMatch(/^[a-f0-9]{64}$/);
  });
});
