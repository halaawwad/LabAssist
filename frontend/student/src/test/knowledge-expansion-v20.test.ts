import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import originalProfiles from "../../../../backend/api/src/circuit-advisory/data/wiring-source-models.v20.json";
import { describe, it, expect } from "vitest";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "../lib/lab/catalog";
import cases from "./fixtures/wiring-atlas-remediation.json";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const review = (data: TestData, extra: TestConditions = {}) =>
  analyzeCircuit(data, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
    virtualProfiles: true,
    ...extra,
  });
const buzzer = (voltage: number, ground = true) => ({
  parts: [
    { id: "s", type: "power-source", x: 0, z: 0, rot: 0, voltage },
    { id: "b", type: "buzzer", x: 2, z: 0, rot: 0 },
  ],
  wires: [
    { id: "positive", from: { partId: "s", pin: 0 }, to: { partId: "b", pin: 0 }, color: "#000" },
    ...(ground
      ? [
          {
            id: "return",
            from: { partId: "s", pin: 1 },
            to: { partId: "b", pin: 1 },
            color: "#f00",
          },
        ]
      : []),
  ],
});
describe("reviewed source quantities actually used in local electrical analysis", () => {
  it.each([1.9, 5.1, 9])("buzzer %s V detects documented operating-range violation", (v) => {
    const r = review(buzzer(v));
    const f = r.findings.find(
      (f) => f.code === "VOLTAGE" && f.evidenceIds.includes("source-v20-samesky-cmi1295ic0385t"),
    );
    expect(f?.severity).toBe("error");
    expect(f?.wireIds).toContain("positive");
    expect(f?.pins).toContain("b:PLUS");
  });
  it.each([2, 3, 5])("buzzer %s V accepts nominal voltage but never certifies operation", (v) => {
    const r = review(buzzer(v));
    expect(r.findings.some((f) => f.code === "DOCUMENTED_SUPPLY")).toBe(true);
    expect(r.findings.some((f) => f.code === "VOLTAGE" && f.severity === "error")).toBe(false);
    expect(r.status).not.toBe("verified");
  });
  it("never applies3V current characteristic at5V", () => {
    expect(review(buzzer(3)).findings.some((f) => f.code === "DOCUMENTED_LOAD")).toBe(true);
    expect(review(buzzer(5)).findings.some((f) => f.code === "DOCUMENTED_LOAD")).toBe(false);
  });
  it("never invents a differential voltage without a return", () =>
    expect(
      review(buzzer(9, false)).findings.some(
        (f) => f.code === "VOLTAGE" && f.evidenceIds.includes("source-v20-samesky-cmi1295ic0385t"),
      ),
    ).toBe(false));
  it("keeps a configured unidentified buzzer variant unresolved", () =>
    expect(
      review(buzzer(3), { componentVariants: { b: "unknown-physical-buzzer" } }).findings.some(
        (f) => f.code === "DOCUMENTED_SUPPLY",
      ),
    ).toBe(false));
  it("detects LCD backlight lacking limiting path and attaches actual wires", () => {
    const c = cases.find((c) => c.id === "C33-C")!;
    const f = review(c.data as TestData).findings.find(
      (f) => f.code === "LED_BRANCH" && f.evidenceIds.includes("source-v20-ocular-gdm1602k-5v"),
    );
    expect(f?.severity).toBe("error");
    expect(f?.wireIds).toContain("w016");
    expect(f?.pins).toContain("dut:LEDA");
  });
  it("series resistor removes the direct LCD backlight finding", () => {
    const c = cases.find((c) => c.id === "C33-A")!;
    expect(
      review(c.data as TestData).findings.some(
        (f) => f.code === "LED_BRANCH" && f.evidenceIds.includes("source-v20-ocular-gdm1602k-5v"),
      ),
    ).toBe(false);
  });
  it("preserves each original source-reviewed representative cumulatively", () => {
    const current = DEFAULT_KNOWLEDGE["verifiedVirtualProfiles"] as { model: string }[];
    for (const original of originalProfiles.profiles) expect(current).toContainEqual(original);
    for (const model of [
      "buzzer",
      "lcd-1602",
      "led-green",
      "led-rgb",
      "seven-seg",
      "lm35",
      "hc-sr04",
      "mg995",
    ])
      expect(current.some((p) => p.model === model)).toBe(true);
  });
});
