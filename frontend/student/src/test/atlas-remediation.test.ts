import anchors from "./fixtures/atlas-assertions.json";
import { it, expect } from "vitest";
import fs from "node:fs";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import cases from "./fixtures/wiring-atlas-remediation.json";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
it("records both explicit and unconfigured automatic-inference atlas suites without altering fixtures", () => {
  const rows = [];
  for (const mode of ["explicit", "automatic"] as const)
    for (const c of cases) {
      const conditions = structuredClone(c.conditions) as AnalysisConditions;
      if (mode === "explicit" && c.id === "C33-B")
        conditions.interfaceModes = { dut: "lcd4-write" };
      if (mode === "automatic") {
        delete conditions.pinFunctions;
        delete conditions.firmwareLibraries;
        delete conditions.interfaceModes;
        delete conditions.highImpedanceInputs;
        delete conditions.i2cAddresses;
        delete conditions.inputPullups;
        delete conditions.uartBaud;
        delete conditions.driverOutputStates;
      }
      try {
        const review = analyzeCircuit(
          c.data as ArchiveData,
          models,
          "en",
          {},
          "",
          false,
          DEFAULT_KNOWLEDGE,
          conditions,
        );
        const codes = review.findings.flatMap((f) => [
            f.code,
            ...(f.relatedConsequences ?? []).map((x) => x.code),
          ]),
          check = c.checks as {
            codes?: string[];
            contains?: string[];
            noErrors?: boolean;
            severity?: string;
            requireAllCodes?: boolean;
          };
        const failed = [];
        if (
          check.codes?.length &&
          !(check.requireAllCodes
            ? check.codes.every((x) => codes.includes(x))
            : check.codes.some((x) => codes.includes(x)))
        )
          failed.push("missing codes " + check.codes.join("/"));
        if (
          check.severity &&
          check.codes?.length &&
          !review.findings.some(
            (f) =>
              f.severity === check.severity &&
              [f.code, ...(f.relatedConsequences ?? []).map((x) => x.code)].some((x) =>
                check.codes!.includes(x),
              ),
          )
        )
          failed.push("wrong diagnostic severity");
        if (check.noErrors && review.findings.some((f) => f.severity === "error"))
          failed.push("unexpected error");
        for (const v of check.contains ?? [])
          if (!JSON.stringify(review.findings).includes(v)) failed.push("missing number " + v);
        for (const pin of (anchors.requiredPins as Record<string, string[]>)[c.id] ?? []) {
          if (
            !review.findings.some(
              (f) =>
                (!check.codes?.length ||
                  [f.code, ...(f.relatedConsequences ?? []).map((x) => x.code)].some((code) =>
                    check.codes!.includes(code),
                  )) &&
                f.pins.includes(pin),
            )
          )
            failed.push("missing diagnostic on actual tested terminal " + pin);
        }
        rows.push({
          id: c.id,
          mode,
          blockReason: c.blockReason,
          status: c.blockReason ? "BLOCKED" : failed.length ? "FAIL" : "PASS",
          failed,
          review,
        });
      } catch (e) {
        rows.push({ id: c.id, mode, status: "EXECUTION_ERROR", error: String(e) });
      }
    }
  fs.mkdirSync("../../docs/acceptance/wiring-remediation", { recursive: true });
  fs.writeFileSync(
    process.env["ATLAS_REPLAY_OUTPUT"] ??
      "../../docs/acceptance/wiring-final-acceptance/engine-replay-v24.json",
    JSON.stringify(rows, null, 2),
  );
  expect(rows.filter((x) => x.status === "EXECUTION_ERROR")).toEqual([]);
  expect(rows.length).toBe(512);
  expect(rows.filter((x) => x.mode === "explicit" && x.status === "FAIL")).toEqual([]);
  // Automatic expectation misses remain reported, never relabeled as successful inference.
  expect(
    rows
      .filter((x) => x.mode === "automatic" && x.status === "FAIL")
      .map((x) => x.id)
      .sort(),
  ).toEqual(
    [
      "C03-B",
      "C13-B",
      "C15-C",
      "C21-A",
      "C26-C",
      "C33-B",
      "C34-B",
      "C50-C",
      "C51-C",
      "C52-C",
      "I06-1",
      "I06-4",
      "I08-2",
    ].sort(),
  );
}, 180000);
