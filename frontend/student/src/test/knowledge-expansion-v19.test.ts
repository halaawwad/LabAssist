import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import { describe, it, expect } from "vitest";
import { electricalAcquisitionTargets } from "../../../../backend/api/src/circuit-advisory/rag/acquisition-planner";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import cases from "./fixtures/wiring-atlas-remediation.json";
import { CATALOG_MAP } from "../lib/lab/catalog";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const run = (id: string) => {
  const c = cases.find((c) => c.id === id)!;
  return analyzeCircuit(c.data as TestData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
    virtualProfiles: true,
  });
};
describe("source reviewed virtual representatives without firmware invention", () => {
  it.each(["C35-C", "C38-C"])("%s detects wrong common-cathode return automatically", (id) => {
    const r = run(id);
    expect(r.findings.some((f) => f.code === "POLARITY" && f.severity === "error")).toBe(true);
    expect(
      r.findings
        .find((f) => f.code === "POLARITY")!
        .evidenceIds.some((id) => id.includes("kingbright")),
    ).toBe(true);
  });
  it.each(["C35-A", "C38-A"])(
    "%s explains conditional channel estimates without certifying operation",
    (id) => {
      const r = run(id);
      expect(r.findings.filter((f) => f.severity === "error")).toEqual([]);
      expect(r.findings.some((f) => f.code === "DOCUMENTED_LED_PROJECTION")).toBe(true);
      expect(r.findings.some((f) => f.code === "DOCUMENTED_LED_AGGREGATE")).toBe(true);
      expect(r.status).toBe("needs_information");
    },
  );
  it("retains an explicitly selected unknown variant", () => {
    const c = cases.find((c) => c.id === "C38-C")!;
    const r = analyzeCircuit(c.data as TestData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
      virtualProfiles: true,
      componentVariants: { dut: "configured-led-rgb" },
    });
    expect(r.findings.some((f) => f.code === "DOCUMENTED_VIRTUAL_MODEL")).toBe(false);
  });
  it.each([
    "ldr-bare",
    "resistor-220",
    "resistor-variable",
    "potentiometer",
    "breadboard",
    "breadboard-400",
    "push-button",
    "power-switch",
  ])("does not request a supply voltage for %s", (type) => {
    const part = { id: "p", type, x: 0, z: 0, rot: 0 },
      data = { parts: [part], wires: [] };
    expect(electricalAcquisitionTargets(part, data, []).quantities).toEqual([]);
  });
  it("requests startup/stall knowledge only when a motor is connected", () => {
    const part = { id: "m", type: "dc-motor", x: 0, z: 0, rot: 0 };
    expect(electricalAcquisitionTargets(part, { parts: [part], wires: [] }, []).quantities).toEqual(
      [],
    );
    expect(
      electricalAcquisitionTargets(
        part,
        {
          parts: [part],
          wires: [
            { id: "w", from: { partId: "m", pin: 0 }, to: { partId: "s", pin: 0 }, color: "#000" },
          ],
        },
        [],
      ).quantities,
    ).toContain("stall_current");
  });
});
