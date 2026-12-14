import { it, expect } from "vitest";
import fixtures from "./fixtures/wiring-atlas-remediation.json";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { validateConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const fixture = (id: string) => structuredClone(fixtures.find((c) => c.id === id)!);
const run = (
  x: ReturnType<typeof fixture>,
  c: AnalysisConditions = x.conditions as AnalysisConditions,
) => analyzeCircuit(x.data as ArchiveData, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, c);
it.each([
  [0, "0 V"],
  [0.25, "1.25 V"],
  [0.5, "2.5 V"],
  [1, "5 V"],
])("solves a pot at position %s without pretending a default position", (position, expected) => {
  const x = fixture("C46-A");
  (
    x.data.parts.find((p) => p.type === "potentiometer") as ArchiveData["parts"][number]
  ).potentiometerPosition = Number(position);
  expect(
    run(x).findings.some((f) => f.code === "DC_ESTIMATE" && f.reason.includes(String(expected))),
  ).toBe(true);
});
it("keeps unknown pot position unresolved rather than inventing 50%", () => {
  const x = fixture("C46-A");
  delete (x.data.parts.find((p) => p.type === "potentiometer") as ArchiveData["parts"][number])
    .potentiometerPosition;
  expect(
    run(x).findings.some(
      (f) =>
        f.code === "DC_ESTIMATE" && f.reason.includes("High-impedance virtual ADC measurement"),
    ),
  ).toBe(false);
});
it("does not assert HIGH with an unknown internal pullup and resolves bias when explicitly enabled", () => {
  const x = fixture("C21-A");
  const unknown = run(x, { virtualProfiles: true });
  expect(unknown.findings.some((f) => f.code === "INPUT_FLOATING")).toBe(true);
  expect(
    unknown.findings.some((f) => f.code === "INPUT_STATE" && f.reason.includes("reads HIGH")),
  ).toBe(false);
  expect(
    run(x).findings.some((f) => f.code === "INPUT_STATE" && f.reason.includes("reads HIGH")),
  ).toBe(true);
});
it("recognizes the closed grounded switch as LOW", () => {
  const x = fixture("C21-A");
  (x.data.parts.find((p) => p.type === "push-button") as ArchiveData["parts"][number]).enabled =
    true;
  expect(run(x).findings.some((f) => f.code === "INPUT_STATE" && f.reason.includes("LOW"))).toBe(
    true,
  );
});
it("requires known opposing drive states before asserting a driven output short", () => {
  const x = fixture("C26-C");
  expect(run(x).findings.some((f) => f.code === "DRIVER_SHORT" && f.severity === "error")).toBe(
    true,
  );
  expect(run(x, { virtualProfiles: true }).findings.some((f) => f.code === "DRIVER_SHORT")).toBe(
    false,
  );
  expect(
    run(x, {
      virtualProfiles: true,
      driverOutputStates: { driver: { OUT1: "low", OUT2: "low" } },
    }).findings.some((f) => f.code === "DRIVER_SHORT"),
  ).toBe(false);
});
it("requires two known baud rates and does not invent a mismatch", () => {
  const x = fixture("I06-4");
  expect(run(x).findings.some((f) => f.code === "UART_BAUD")).toBe(true);
  const c = structuredClone(x.conditions) as AnalysisConditions;
  delete c.uartBaud;
  expect(run(x, c).findings.some((f) => f.code === "UART_BAUD")).toBe(false);
});
it("validates bound operational inputs without accepting malformed values", () => {
  const x = fixture("C26-C");
  expect(() =>
    validateConditions(
      { driverOutputStates: { driver: { OUT1: "low", OUT2: "high" } } },
      x.data as ArchiveData,
    ),
  ).not.toThrow();
  expect(() => validateConditions({ uartBaud: { u: 0 } }, x.data as ArchiveData)).toThrow();
  expect(() =>
    validateConditions({ inputPullups: { unknown: ["D2"] } }, x.data as ArchiveData),
  ).toThrow();
});
