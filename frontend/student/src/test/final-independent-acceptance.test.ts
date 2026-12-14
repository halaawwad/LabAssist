import type { ArchiveData as TestData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions as TestConditions } from "../../../../backend/api/src/circuit-advisory/conditions";
import { it, expect, afterAll } from "vitest";
import fs from "node:fs";
import crypto from "node:crypto";
import suite from "./fixtures/final-independent-oracles.json";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../backend/api/src/circuit-advisory/knowledge-data";
import { CATALOG_MAP } from "@/lib/lab/catalog";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: { pins: m.pins },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const results: { passed: boolean; [key: string]: unknown }[] = [];
const oracleChecksum = crypto.createHash("sha256").update(JSON.stringify(suite)).digest("hex");
type IndependentCase = {
  id: string;
  purpose: string;
  controller: string;
  pin: string;
  load: string;
  terminal: string;
  volts: number;
  currentA: number;
  sourceToGpio?: boolean;
  reverse?: boolean;
  short?: boolean;
  switchShort?: boolean;
  enabled?: boolean;
  conditions?: TestConditions;
  resistors?: [string, string, string, number][];
  expect?: string[];
  reject?: string[];
  rejectFaultCodes?: string[];
};
for (const c of suite.cases as unknown as IndependentCase[])
  it(c.id + " " + c.purpose, () => {
    const d: TestData = { parts: [], wires: [] };
    const add = (id: string, type: string, extra = {}) => {
      d.parts.push({ id, type, x: 0, z: 0, rot: 0, ...extra });
    };
    const pin = (id: string, name: string) => {
      const type = d.parts.find((p) => p.id === id)!.type;
      const n = CATALOG_MAP[type]!.pins.findIndex((p) => p.name === name);
      if (n < 0) throw Error(type + ":" + name);
      return n;
    };
    const wire = (a: string, ap: string, b: string, bp: string) =>
      d.wires.push({
        id: "w" + d.wires.length,
        from: { partId: a, pin: pin(a, ap) },
        to: { partId: b, pin: pin(b, bp) },
        color: "#f0c020",
        type: "power",
        gauge: 22,
      });
    const ground = (type: string) => CATALOG_MAP[type]!.pins.find((p) => p.kind === "ground")!.name;
    if (c.resistors) {
      add("s", "power-source", { voltage: c.volts });
      const nodes = new Map<string, [string, string]>([
        ["p", ["s", "PLUS"]],
        ["g", ["s", "MINUS"]],
      ]);
      for (const [id, a, b, ohms] of c.resistors) {
        add(id, "resistor-variable", { resistance: ohms });
        for (const [node, terminal] of [[a, "P1"] as const, [b, "P2"] as const]) {
          const old = nodes.get(node);
          if (old) wire(id, terminal, ...old);
          else nodes.set(node, [id, terminal]);
        }
      }
    } else if (c.sourceToGpio) {
      add("s", "power-source", { voltage: c.volts });
      add("u", c.controller);
      wire("s", "MINUS", "u", ground(c.controller));
      wire("s", "PLUS", "u", c.pin);
    } else if (c.reverse) {
      add("s", "power-source", { voltage: c.volts });
      add("load", c.load);
      wire("s", "PLUS", "load", "GND");
      wire("s", "MINUS", "load", c.load === "lm35" ? "VS" : "VCC");
    } else if (c.short || c.switchShort) {
      add("s", "power-source", { voltage: c.volts });
      if (c.short) {
        wire("s", "PLUS", "s", "MINUS");
        add("r", "resistor-variable", { resistance: 3300 });
        wire("s", "PLUS", "r", "P1");
        wire("r", "P2", "s", "MINUS");
      } else {
        add("switch", "power-switch", { enabled: c.enabled });
        wire("s", "PLUS", "switch", "IN");
        wire("switch", "OUT", "s", "MINUS");
      }
    } else {
      add("u", c.controller);
      add("load", c.load);
      wire("u", c.pin, "load", c.terminal);
    }
    const conditions = { virtualProfiles: true, ...c.conditions };
    const r = analyzeCircuit(d, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, conditions);
    const codes = r.findings.flatMap((f) => [
      f.code,
      ...(f.relatedConsequences ?? []).map((x) => x.code),
    ]);
    const entry: {
      passed: boolean;
      expectedSourceCurrentA?: number;
      actualRoundedSourceCurrentA?: number;
      [key: string]: unknown;
    } = {
      id: c.id,
      purpose: c.purpose,
      data: d,
      conditions,
      expected: c.expect ?? [],
      forbidden: c.reject ?? [],
      forbiddenFaultCodes: c.rejectFaultCodes ?? [],
      diagnostics: r.findings,
      status: r.status,
      passed: false,
    };
    results.push(entry);
    for (const code of c.expect ?? []) expect(codes, JSON.stringify(r.findings)).toContain(code);
    for (const code of c.reject ?? [])
      expect(codes, JSON.stringify(r.findings)).not.toContain(code);
    for (const code of c.rejectFaultCodes ?? [])
      expect(
        r.findings.some((f) => f.code === code && ["error", "warning"].includes(f.severity)),
        JSON.stringify(r.findings),
      ).toBe(false);
    if (c.resistors) {
      const estimate = r.findings.find(
        (f) => f.partIds.includes("s") && /source demand I=/.test(f.reason),
      );
      expect(estimate, JSON.stringify(r.findings)).toBeDefined();
      const measured = Number(estimate!.reason.match(/source demand I=([\d.]+) mA/)![1]) / 1000;
      entry.expectedSourceCurrentA = c.currentA;
      entry.actualRoundedSourceCurrentA = measured;
      expect(Math.abs(measured - c.currentA)).toBeLessThanOrEqual(0.00000501);
    }
    entry.passed = true;
  });
afterAll(() => {
  fs.mkdirSync("../../docs/acceptance/wiring-final-acceptance", { recursive: true });
  fs.writeFileSync(
    "../../docs/acceptance/wiring-final-acceptance/independent-thirty.json",
    JSON.stringify(
      {
        oracleChecksum,
        classification: "Independent static-analysis scenarios, not physical or simulated tests",
        passed: results.filter((r) => r.passed).length,
        total: results.length,
        results,
      },
      null,
      2,
    ),
  );
});
