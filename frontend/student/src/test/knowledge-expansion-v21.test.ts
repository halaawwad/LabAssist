import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import { it, expect } from "vitest";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "../lib/lab/catalog";
import learned from "./fixtures/hybrid-knowledge-reuse.json";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const run = (data: TestData, c: TestConditions) =>
  analyzeCircuit(data, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, c);
it("reuses the already approved fact locally with an automatic LM35 identity and no network provider", () => {
  const c = structuredClone(learned.conditions) as TestConditions;
  delete c.componentVariants;
  const r = run(learned.data as TestData, c);
  expect(r.findings.some((f) => f.code === "LEARNED_OUTPUT_LIMIT" && f.severity === "error")).toBe(
    true,
  );
  expect(
    DEFAULT_KNOWLEDGE.facts.filter(
      (f) => f.id === "rag-reviewed-d7a49d6edc3f3e6b5a70-output-current",
    ),
  ).toHaveLength(1);
});
it("a corrected load clears the learned bound, retaining operating uncertainty", () => {
  const c = structuredClone(learned.conditions) as TestConditions;
  delete c.componentVariants;
  const d = structuredClone(learned.data) as TestData;
  d.parts.find((p) => p.id === "r")!.resistance = 1000;
  const r = run(d, c);
  expect(r.findings.some((f) => f.code === "LEARNED_OUTPUT_LIMIT")).toBe(false);
  expect(r.status).toBe("needs_information");
});
it("never invents the actual LM35 output voltage to calculate a load", () => {
  const c = structuredClone(learned.conditions) as TestConditions;
  delete c.componentVariants;
  delete c.measuredPinVoltagesV;
  expect(
    run(learned.data as TestData, c).findings.some((f) => f.code === "LEARNED_OUTPUT_LIMIT"),
  ).toBe(false);
});

it("generalizes learned output loading to series resistance rather than exact templates", () => {
  const d = structuredClone(learned.data) as TestData;
  d.parts.find((p) => p.id === "r")!.resistance = 50;
  d.parts.push({ id: "r2", type: "resistor-variable", x: 5, z: 0, rot: 0, resistance: 50 });
  d.wires.find((w) => w.id === "learned-w4")!.to = { partId: "r2", pin: 0 };
  d.wires.push({
    id: "series-return",
    from: { partId: "r2", pin: 1 },
    to: { partId: "u", pin: 22 },
    color: "#000",
  });
  const c = structuredClone(learned.conditions) as TestConditions;
  delete c.componentVariants;
  const f = run(d, c).findings.find((f) => f.code === "LEARNED_OUTPUT_LIMIT");
  expect(f?.reason).toContain("15.000 mA");
  expect(f?.wireIds).toContain("series-return");
});
it("sums independently connected parallel loads using KCL", () => {
  const d = structuredClone(learned.data) as TestData;
  d.parts.push({ id: "r2", type: "resistor-variable", x: 5, z: 0, rot: 0, resistance: 100 });
  d.wires.push(
    {
      id: "parallel-out",
      from: { partId: "sensor", pin: 1 },
      to: { partId: "r2", pin: 0 },
      color: "#000",
    },
    {
      id: "parallel-return",
      from: { partId: "r2", pin: 1 },
      to: { partId: "u", pin: 22 },
      color: "#000",
    },
  );
  const c = structuredClone(learned.conditions) as TestConditions;
  delete c.componentVariants;
  expect(run(d, c).findings.find((f) => f.code === "LEARNED_OUTPUT_LIMIT")?.reason).toContain(
    "30.000 mA",
  );
});
it("does not claim complete numerical current with an unknown active branch", () => {
  const d = structuredClone(learned.data) as TestData;
  d.parts.push({ id: "other", type: "led-red", x: 5, z: 0, rot: 0 });
  d.wires.push({
    id: "unknown-load",
    from: { partId: "sensor", pin: 1 },
    to: { partId: "other", pin: 0 },
    color: "#000",
  });
  const c = structuredClone(learned.conditions) as TestConditions;
  delete c.componentVariants;
  const r = run(d, c);
  expect(r.findings.some((f) => f.code === "LEARNED_MODEL_GAP")).toBe(true);
  expect(r.findings.some((f) => f.code === "LEARNED_OUTPUT_LIMIT")).toBe(false);
});

it("follows resistor connections through a breadboard internal group", () => {
  const d = structuredClone(learned.data) as TestData;
  d.parts.find((p) => p.id === "r")!.resistance = 40;
  d.parts.push(
    { id: "r2", type: "resistor-variable", x: 5, z: 0, rot: 0, resistance: 60 },
    { id: "bb", type: "breadboard-400", x: 0, z: 4, rot: 0 },
  );
  d.wires.find((w) => w.id === "learned-w4")!.to = { partId: "bb", pin: 0 };
  d.wires.push(
    {
      id: "board-to-load",
      from: { partId: "bb", pin: 1 },
      to: { partId: "r2", pin: 0 },
      color: "#000",
    },
    {
      id: "board-return",
      from: { partId: "r2", pin: 1 },
      to: { partId: "u", pin: 22 },
      color: "#000",
    },
  );
  const c = structuredClone(learned.conditions) as TestConditions;
  delete c.componentVariants;
  const f = run(d, c).findings.find((f) => f.code === "LEARNED_OUTPUT_LIMIT");
  expect(f?.reason).toContain("15.000 mA");
  expect(f?.wireIds).toContain("board-to-load");
});
