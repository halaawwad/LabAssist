import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import type { WiringKnowledge as TestKnowledge } from "../../../../backend/api/src/circuit-advisory/knowledge-types";
import { it, expect } from "vitest";
import fs from "node:fs";
import cases from "./fixtures/wiring-atlas-remediation.json";
import conditional from "./fixtures/automatic-conditional-oracles.v32.json";
import gaps from "../../../../backend/api/test/fixtures/remaining-electrical-inputs.v32.json";
import release from "../../../../backend/api/src/circuit-advisory/data/wiring-learned-ssd1306.v32.json";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "../lib/lab/catalog";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const knowledge = {
  ...DEFAULT_KNOWLEDGE,
  facts: [...DEFAULT_KNOWLEDGE.facts, ...release.facts],
  evidence: [...DEFAULT_KNOWLEDGE.evidence, ...release.evidence],
} as unknown as TestKnowledge;
const dir = "../../backend/api/src/circuit-advisory",
  ruleFiles = fs
    .readdirSync(dir)
    .filter((p) => p.endsWith(".ts") && !p.includes("copy") && !p.includes("knowledge"))
    .map((name) => ({
      path: "backend/api/src/circuit-advisory/" + name,
      lines: fs.readFileSync(dir + "/" + name, "utf8").split("\n"),
    }));
const classifications = (kind: string) =>
  /outside_static/.test(kind)
    ? ["Unsupported physical or dynamic behavior"]
    : /historical_fixture/.test(kind)
      ? ["Incorrect or incomplete test fixture"]
      : /firmware|reset_time|energized_bridge|unknown_energized/.test(kind)
        ? ["Missing firmware state", "Missing operating parameter"]
        : /legacy_variant|unidentified|voltage_specific/.test(kind)
          ? ["Missing exact component identity", "Missing verified component fact"]
          : /unknown_legacy_jumper|driver_setting/.test(kind)
            ? ["Missing operating parameter"]
            : ["Missing verified component fact", "Missing operating parameter"];
it("traces every13 historical inference miss and30 unresolved case to exact inputs,active knowledge and executable rules", () => {
  const rows: {
    id: string;
    exactMissingInformation: string[];
    classifications: string[];
    [key: string]: unknown;
  }[] = [];
  for (const id of [...conditional.rows.map((r) => r.id), ...gaps.rows.map((r) => r.id)]) {
    const c = cases.find((c) => c.id === id)!;
    expect(c).toBeTruthy();
    const oracle = conditional.rows.find((r) => r.id === id),
      gap = gaps.rows.find((r) => r.id === id),
      conditions: TestConditions = structuredClone(c.conditions) as TestConditions;
    if (oracle)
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
        delete conditions[key as keyof TestConditions];
    const r = analyzeCircuit(
        c.data as TestData,
        models,
        "en",
        {},
        "",
        false,
        knowledge,
        conditions,
      ),
      codes = [
        ...new Set(
          r.findings.flatMap((f) => [f.code, ...(f.relatedConsequences ?? []).map((c) => c.code)]),
        ),
      ],
      types = new Set(c.data.parts.map((p) => p.type));
    rows.push({
      id,
      classifications: oracle
        ? ["Missing firmware state", "Incorrect or incomplete test fixture"]
        : classifications(gap!.classification),
      historicalExpected: c.expected,
      historicalChecks: c.checks,
      historicalBlockReason: c.blockReason,
      fixture: {
        file: "frontend/student/src/test/fixtures/wiring-atlas-remediation.json",
        arrayIndex: cases.findIndex((c) => c.id === id),
      },
      actualConditions: conditions,
      withheldInputs: oracle?.withheldInputs,
      exactMissingInformation: gap?.exactMissingInformation ?? Object.keys(oracle!.withheldInputs),
      reason: gap?.reasonAr ?? oracle,
      actualStatus: r.status,
      actualDiagnostics: r.findings,
      knowledgeRecords: knowledge.facts
        .filter((f) => types.has(f.model))
        .map((f) => ({
          id: f.id,
          model: f.model,
          variant: f["variant"],
          quantity: f.quantity,
          verificationStatus: f.verificationStatus,
          evidenceIds: f.evidenceIds,
          sourceReferences: f.sourceReferences,
        })),
      ruleLocations: codes.map((code) => ({
        code,
        locations: ruleFiles.flatMap((file) =>
          file.lines.flatMap((line, index) =>
            line.includes("'" + code + "'") || line.includes('"' + code + '"')
              ? [{ file: file.path, line: index + 1 }]
              : [],
          ),
        ),
      })),
      notAssumedSafe: true,
      historicalOutcomeRewritten: false,
    });
  }
  expect(rows).toHaveLength(43);
  expect(new Set(rows.map((r) => r.id)).size).toBe(43);
  expect(
    rows.every((r) => r.exactMissingInformation.length > 0 && r.classifications.length > 0),
  ).toBe(true);
  fs.mkdirSync("../../.local", { recursive: true });
  fs.writeFileSync(
    process.env["WIRING_CURRENT_MATRIX_OUTPUT"] ?? "../../.local/wiring-current-43-matrix.json",
    JSON.stringify(
      {
        method:
          "Actual current deterministic analysis with reviewed learned fact; original fixture and historical outcomes untouched",
        rows,
      },
      null,
      2,
    ),
  );
}, 30000);
