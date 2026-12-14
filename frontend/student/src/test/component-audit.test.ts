import oldCatalog from "../../../../backend/api/shared-data/20261203003000_complete_lab_catalog.json";
import { it, expect } from "vitest";
import cases from "./fixtures/component-audit-v15.v30-reviewed.json";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: m,
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
it("covers all 54 canonical catalog component models without duplicating identities", () => {
  expect(new Set(cases.slice(0, 54).map((c) => c.id)).size).toBe(54);
  expect(
    cases
      .slice(0, 54)
      .map((c) => c.id)
      .sort(),
  ).toEqual(
    Object.keys(CATALOG_MAP)
      .filter((id) => id !== "soyo-sy42sth38-1684a")
      .sort(),
  );
});
it.each(cases)("$id diagnoses the specified mistake and removes it after correction", (c) => {
  const run = (data: unknown, conditions: unknown) =>
    analyzeCircuit(data as ArchiveData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, {
      virtualProfiles: true,
      ...(conditions as object),
    });
  const good = run(c.good, c.goodConditions);
  expect(good.findings.filter((f) => f.severity === "error")).toEqual([]);
  const bad = run(c.bad, c.badConditions);
  expect(
    bad.findings.some((f) =>
      [f.code, ...(f.relatedConsequences ?? []).map((x) => x.code)].some((code) =>
        c.expectedBadCodes.includes(code),
      ),
    ),
  ).toBe(true);
  const restored = run(c.good, c.goodConditions);
  expect(restored.findings.filter((f) => f.severity === "error")).toEqual([]);
  expect(restored.graphHash).toBe(good.graphHash);
  expect(c.physicalFunctionVerified).toBe(false);
});
it("keeps the original54 model order and appends the approved motor", () => {
  const old = oldCatalog.parts.map((p) => p.model);
  expect(Object.keys(CATALOG_MAP).slice(0, 54)).toEqual(old);
  expect(Object.keys(CATALOG_MAP).at(-1)).toBe("soyo-sy42sth38-1684a");
});
