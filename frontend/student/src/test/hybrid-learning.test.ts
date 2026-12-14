import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import type { WiringKnowledge as TestKnowledge } from "../../../../backend/api/src/circuit-advisory/knowledge-types";
import { it, expect } from "vitest";
import { learnedFactChecks } from "../../../../backend/api/src/circuit-advisory/rag/learned-checks";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "../lib/lab/catalog";
import fixture from "./fixtures/hybrid-knowledge-reuse.json";
import release from "../../../../docs/acceptance/wiring-hybrid-v18/reviewed-learning-release.json";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
function run(
  mutator?: (data: TestData, conditions: TestConditions) => void,
  knowledge: TestKnowledge = {
    ...DEFAULT_KNOWLEDGE,
    facts: [...DEFAULT_KNOWLEDGE.facts, ...release.release.facts] as TestKnowledge["facts"],
  },
) {
  const d = structuredClone(fixture.data) as TestData,
    c = structuredClone(fixture.conditions) as TestConditions;
  mutator?.(d, c);
  const out: Parameters<Parameters<typeof learnedFactChecks>[4]>[] = [];
  learnedFactChecks(d as TestData, models, knowledge, c as TestConditions, (...args) =>
    out.push(args),
  );
  return out;
}
it("uses independently reviewed output stress evidence and computes 15 mA demand, never achievable performance", () => {
  const out = run();
  const f = out.find((x) => x[0] === "LEARNED_OUTPUT_LIMIT");
  expect(f).toBeDefined();
  expect(f![6]).toContain("15.000 mA");
  expect(f![6]).toContain("not an achievable sensor output");
  expect(f![5]).toEqual(release.release.facts[0]!.evidenceIds);
});
it("does not apply an unapproved model extraction when the approved learned release is absent", () => {
  const isolated = {
    ...DEFAULT_KNOWLEDGE,
    facts: DEFAULT_KNOWLEDGE.facts.filter(
      (f) => !release.release.facts.some((approved) => approved.id === f.id),
    ),
    unverifiedCandidates: release.release.facts,
  };
  expect(run(undefined, isolated)).toEqual([]);
});
it("requires exact physical variant selection", () =>
  expect(
    run((_d, c) => {
      delete c.componentVariants;
    }),
  ).toEqual([]));
it("does not invent a voltage measurement", () =>
  expect(
    run((_d, c) => {
      delete c.measuredPinVoltagesV;
    }).some((x) => x[0] === "LEARNED_OUTPUT_LIMIT"),
  ).toBe(false));
it("removes resolved overload after changing resistance without calling it safe", () => {
  const out = run((d) => {
    d.parts.find((p) => p.id === "r")!.resistance = 1000;
  });
  expect(out.some((x) => x[0] === "LEARNED_OUTPUT_LIMIT")).toBe(false);
  expect(out[0]![6]).toContain("not a recommended operating current");
});
it("applies quantitative limits at the documented boundary", () => {
  expect(
    run((d) => {
      d.parts.find((p) => p.id === "r")!.resistance = 150;
    }).some((x) => x[0] === "LEARNED_OUTPUT_LIMIT"),
  ).toBe(false);
  expect(
    run((d) => {
      d.parts.find((p) => p.id === "r")!.resistance = 149;
    }).some((x) => x[0] === "LEARNED_OUTPUT_LIMIT"),
  ).toBe(true);
});
