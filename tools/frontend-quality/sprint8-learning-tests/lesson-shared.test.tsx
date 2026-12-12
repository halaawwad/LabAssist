import { describe, expect, it } from "vitest";
import { describeDiagram, layoutDiagram } from "../../../shared/learning-hub/diagram-layout";
import { evidenceLabel, fallbackSource, resolveSources, safeUrl, sourceName, weekSummaries } from "../../../shared/learning-hub/lesson-view";
import type { LessonDiagram } from "../../../shared/contracts/learning-hub";
import { planView, task, wiringDiagram } from "./fixtures";

const finite = (layout: ReturnType<typeof layoutDiagram>) =>
  layout.items.every((p) => Object.values(p).every((v) => typeof v !== "number" || Number.isFinite(v))) &&
  Number.isFinite(layout.width) &&
  Number.isFinite(layout.height);

describe("shared diagram layout (web and mobile draw the same primitives)", () => {
  it("lays out wiring with labelled pins, coloured wires, arrows and a legend", () => {
    const layout = layoutDiagram(wiringDiagram("verified"));
    expect(finite(layout)).toBe(true);
    const texts = layout.items.flatMap((p) => (p.t === "text" ? [p.text] : []));
    expect(texts).toEqual(expect.arrayContaining(["ESP32", "Sensor", "GPIO4", "OUT", "data", "Signal", "Ground"]));
    expect(layout.items.some((p) => p.t === "arrow" && p.fill === "#d6a91a")).toBe(true);
    expect(layout.items.filter((p) => p.t === "path" && p.stroke === "#262626").length).toBeGreaterThan(0);
    expect(describeDiagram(wiringDiagram("verified"))).toEqual(["Sensor OUT → ESP32 GPIO4 (data)", "Sensor GND → ESP32 GND"]);
  });

  it("lays out block, concept, pinout and waveform diagrams and skips broken references", () => {
    const block: LessonDiagram = {
      kind: "block", title: "Flow", caption: "", evidence: "illustrative", signals: [], legend: [], sourceRefs: [],
      nodes: [
        { id: "a", label: "Sensor", role: "sensor", pins: [] },
        { id: "b", label: "Controller", role: "controller", pins: [] },
        { id: "c", label: "Display", role: "actuator", pins: [] },
      ],
      edges: [
        { from: "a", to: "b", label: "reads", color: "blue", style: "solid", arrow: true },
        { from: "b", to: "c", color: "green", style: "dashed", arrow: true },
        { from: "c", to: "a", color: "gray", style: "solid", arrow: true },
        { from: "ghost", to: "a", color: "gray", style: "solid", arrow: true },
      ],
    };
    const flow = layoutDiagram(block);
    expect(finite(flow)).toBe(true);
    expect(flow.items.filter((p) => p.t === "rect")).toHaveLength(3);
    expect(flow.items.filter((p) => p.t === "arrow")).toHaveLength(3);
    const pinout = layoutDiagram({ ...block, kind: "pinout", edges: [], nodes: [{ id: "m", label: "Module", role: "module", pins: [{ id: "v", label: "VCC", function: "Power in" }, { id: "g", label: "GND", function: "Ground" }, { id: "o", label: "OUT", function: "Signal" }] }] });
    expect(pinout.items.flatMap((p) => (p.t === "text" ? [p.text] : []))).toEqual(expect.arrayContaining(["VCC", "Power in", "OUT", "Signal"]));
    const wave = layoutDiagram({ ...block, kind: "waveform", nodes: [], edges: [], signals: [{ label: "PWM", levels: [1, 0, 1, 1, 0] }] });
    expect(finite(wave)).toBe(true);
    expect(wave.items.some((p) => p.t === "path" && p.d.includes("V"))).toBe(true);
    expect(layoutDiagram({ ...block, nodes: [], edges: [] }).items).toEqual([]);
    expect(describeDiagram({ ...block, kind: "waveform", signals: [{ label: "PWM", levels: [1, 0] }] })).toEqual(["PWM: 10"]);
  });
});

describe("weekly plan summaries", () => {
  it("reports dates, objective, progress and current/overdue state per week", () => {
    const plan = planView([task("t1", 1, { status: "DONE" }), task("t2", 1, { overdue: true }), task("t3", 2), task("t4", 2, { status: "DONE" }), task("t5", 3, { status: "DONE" })]);
    const [w1, w2, w3] = weekSummaries(plan);
    expect(w1).toMatchObject({ week: 1, done: 1, total: 2, percent: 50, overdue: 1, state: "overdue", goal: "Objective of week 1" });
    expect(w2).toMatchObject({ week: 2, done: 1, total: 2, current: true, state: "current" });
    expect(w3).toMatchObject({ week: 3, done: 1, total: 1, percent: 100, state: "done" });
    expect(weekSummaries({ ...plan, tasks: [] })[2]).toMatchObject({ total: 0, percent: 0, state: "upcoming" });
  });
});

describe("readable sources", () => {
  it("never shows raw ids and links only stored http(s) URLs", () => {
    const sources = planView([]).sources;
    const resolved = resolveSources(["datasheet:esp32:1", "catalog:relay_module", "analysis:7f1c2a9e-1111-2222-3333-444455556666", "datasheet:esp32:1"], sources);
    expect(resolved.map((s) => sourceName(s))).toEqual(["ESP32 datasheet (Espressif) · Datasheet", "relay module · Component catalog", "Project analysis"]);
    expect(resolved.map((s) => sourceName(s, true))[2]).toBe("تحليل المشروع");
    expect(fallbackSource("weird")).toMatchObject({ type: "resource", title: "" });
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("https://docs.example.org/x.pdf")).toBe("https://docs.example.org/x.pdf");
    expect(evidenceLabel("wiring", "illustrative")).toMatch(/not verified wiring/);
    expect(evidenceLabel("block", "illustrative", true)).toBe("رسم توضيحي للمفهوم");
    expect(evidenceLabel("pinout", "verified")).toMatch(/^Verified wiring/);
  });
});
