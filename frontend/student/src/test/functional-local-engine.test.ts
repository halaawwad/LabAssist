import { it, expect, describe } from "vitest";
import { analyzeCircuit } from "../../../../backend/api/src/circuit-advisory/engine";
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
const part = (id: string, type: string) => ({ id, type, x: 0, z: 0, rot: 0 });
function graph(a: string, b: string, ap: string, bp: string) {
  const data: ArchiveData = { parts: [part("a", a), part("b", b)], wires: [] };
  connect(data, "a", ap, "b", bp);
  return data;
}
function connect(data: ArchiveData, a: string, ap: string, b: string, bp: string) {
  const pin = (id: string, name: string) => {
    const p = data.parts.find((p) => p.id === id)!;
    const index = CATALOG_MAP[p.type]!.pins.findIndex((p) => p.name === name);
    if (index < 0) throw Error(p.type + ":" + name);
    return index;
  };
  data.wires.push({
    id: "w" + data.wires.length,
    from: { partId: a, pin: pin(a, ap) },
    to: { partId: b, pin: pin(b, bp) },
    color: "#000",
    type: "power",
    gauge: 22,
  });
}
function review(data: ArchiveData, c: AnalysisConditions = {}) {
  return analyzeCircuit(data, models, "en", {}, "", false, DEFAULT_KNOWLEDGE, c);
}
describe("actual catalog functional contracts in browser-compatible local engine", () => {
  it("allows UNO D7 for servo pulses without demanding hardware PWM", () => {
    const r = review(graph("sg90", "arduino-uno", "SIGNAL", "D7"), {
      pinFunctions: { b: { D7: "servo-control" } },
      firmwareLibraries: { b: ["arduino-servo-avr-1.2.2"] },
    });
    expect(
      r.findings.filter(
        (f) =>
          f.severity === "error" &&
          ["CAPABILITY", "FUNCTION_DIRECTION", "SIGNAL_MODE"].includes(f.code),
      ),
    ).toEqual([]);
    expect(r.status).toBe("needs_information");
  });
  it("rejects an explicitly configured input driving a servo", () => {
    expect(
      review(graph("sg90", "arduino-uno", "SIGNAL", "D7"), {
        pinFunctions: { b: { D7: "gpio-input" } },
      }).findings.some((f) => f.code === "FUNCTION_DIRECTION"),
    ).toBe(true);
  });
  it("rejects a constant 5V servo signal", () => {
    expect(
      review(graph("sg90", "arduino-uno", "SIGNAL", "5V")).findings.some(
        (f) => f.code === "SIGNAL_CONSTANT",
      ),
    ).toBe(true);
  });
  it("rejects input-only GPIO34 driving a servo without waiting for firmware declaration", () => {
    expect(
      review(graph("sg90", "esp32", "SIGNAL", "GPIO34")).findings.some(
        (f) => f.code === "FUNCTION_DIRECTION",
      ),
    ).toBe(true);
  });
  it("rejects declared hardware PWM on D7 for ENA", () => {
    expect(
      review(graph("l298n", "arduino-uno", "ENA", "D7"), {
        pinFunctions: { b: { D7: "pwm" } },
      }).findings.some((f) => f.code === "CAPABILITY" && f.severity === "error"),
    ).toBe(true);
  });
  it("does not reject D7 for ENA on/off control", () => {
    expect(
      review(graph("l298n", "arduino-uno", "ENA", "D7"), {
        pinFunctions: { b: { D7: "gpio-output" } },
      }).findings.some((f) => f.code === "CAPABILITY" && f.severity === "error"),
    ).toBe(false);
  });
  it("does not reject D9 hardware PWM when Timer1 is available", () => {
    expect(
      review(graph("l298n", "arduino-uno", "ENA", "D9"), {
        pinFunctions: { b: { D9: "pwm" } },
      }).findings.some(
        (f) => ["CAPABILITY", "TIMER_CONFLICT"].includes(f.code) && f.severity === "error",
      ),
    ).toBe(false);
  });
  it("rejects LM35 analog output at D7 automatically", () => {
    expect(
      review(graph("lm35", "arduino-uno", "OUT", "D7")).findings.some(
        (f) => f.code === "FUNCTION_ADC",
      ),
    ).toBe(true);
  });
  it("permits ADC acquisition on A0 while retaining electrical prerequisites", () => {
    expect(
      review(graph("lm35", "arduino-uno", "OUT", "A0"), {
        pinFunctions: { b: { A0: "adc" } },
      }).findings.some((f) => f.code === "FUNCTION_ADC"),
    ).toBe(false);
  });
  it("does not require a PWM pin for DHT22 data", () => {
    expect(
      review(graph("dht22", "arduino-uno", "DATA", "D7")).findings.some(
        (f) => f.code === "FUNCTION_BIDIRECTIONAL",
      ),
    ).toBe(false);
  });
  it("rejects DHT22 on input-only GPIO34", () => {
    expect(
      review(graph("dht22", "esp32", "DATA", "GPIO34")).findings.some(
        (f) => f.code === "FUNCTION_BIDIRECTIONAL",
      ),
    ).toBe(true);
  });
  it("rejects OLED SDA on UNO A5", () => {
    expect(
      review(graph("oled", "arduino-uno", "SDA", "A5")).findings.some(
        (f) => f.code === "BUS_CROSSED",
      ),
    ).toBe(true);
  });
  it("does not reject OLED SDA on UNO A4 as a protocol crossing", () => {
    expect(
      review(graph("oled", "arduino-uno", "SDA", "A4")).findings.some(
        (f) => f.code === "BUS_CROSSED",
      ),
    ).toBe(false);
  });
  it("detects explicit Servo Timer1 conflict on UNO D9 and identifies affected wire", () => {
    const data = graph("l298n", "arduino-uno", "ENA", "D9");
    data.parts.push(part("s", "sg90"));
    connect(data, "s", "SIGNAL", "b", "D7");
    const r = review(data, {
      pinFunctions: { b: { D7: "servo-control", D9: "pwm" } },
      firmwareLibraries: { b: ["arduino-servo-avr-1.2.2"] },
    });
    expect(r.findings.find((f) => f.code === "TIMER_CONFLICT")?.wireIds).toContain("w0");
    expect(r.evidence.some((e) => e.id === "arduino-servo-avr-1.2.2")).toBe(true);
  });
  it("traces an analog misuse through real breadboard internal connectivity", () => {
    const data: ArchiveData = {
      parts: [part("a", "lm35"), part("b", "arduino-uno"), part("bb", "breadboard")],
      wires: [],
    };
    connect(data, "a", "OUT", "bb", "A1");
    connect(data, "bb", "B1", "b", "D7");
    const f = review(data).findings.find((f) => f.code === "FUNCTION_ADC");
    expect(f?.wireIds.sort()).toEqual(["w0", "w1"]);
  });
});
