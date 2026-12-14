import { describe, it, expect } from "vitest";
import { liveElectrical } from "../../../../shared/circuits/electrical-live";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: m,
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
const part = (id: string, type: string, props = {}) => ({ id, type, x: 0, z: 0, rot: 0, ...props });
function wire(data: ArchiveData, id: string, a: string, an: string, b: string, bn: string) {
  const pin = (id: string, name: string) =>
    CATALOG_MAP[data.parts.find((p) => p.id === id)!.type]!.pins.findIndex((p) => p.name === name);
  return {
    id,
    from: { partId: a, pin: pin(a, an) },
    to: { partId: b, pin: pin(b, bn) },
    color: "#123456",
    type: "power" as const,
    gauge: 22 as const,
  };
}
describe("proactive offline graph checks on independently constructed circuits", () => {
  it("detects direct supply short and clears immediately when removed", () => {
    const d: ArchiveData = { parts: [part("s", "power-source", { voltage: 9 })], wires: [] };
    d.wires.push(wire(d, "short", "s", "PLUS", "s", "MINUS"));
    expect(
      liveElectrical(d, models).some((f) => f.code === "SHORT" && f.wireIds.includes("short")),
    ).toBe(true);
    d.wires = [];
    expect(liveElectrical(d, models).some((f) => f.code === "SHORT")).toBe(false);
  });
  it("detects indirect short over a breadboard strip", () => {
    const d: ArchiveData = {
      parts: [part("s", "power-source", { voltage: 5 }), part("b", "breadboard")],
      wires: [],
    };
    const pins = CATALOG_MAP["breadboard"]!.pins;
    const a = pins.find((p) => p.internalNet)!;
    const b = pins.find((p) => p.name !== a.name && p.internalNet === a.internalNet)!;
    d.wires = [wire(d, "a", "s", "PLUS", "b", a.name), wire(d, "b", "s", "MINUS", "b", b.name)];
    expect(
      liveElectrical(d, models).some((f) => f.code === "SHORT" && f.wireIds.length === 2),
    ).toBe(true);
  });
  it("checks the LM35 recommended supply with a confirmed ground reference", () => {
    const d: ArchiveData = {
      parts: [part("s", "power-source", { voltage: 3.3 }), part("t", "lm35")],
      wires: [],
    };
    d.wires = [wire(d, "v", "s", "PLUS", "t", "VS"), wire(d, "g", "s", "MINUS", "t", "GND")];
    expect(liveElectrical(d, models).some((f) => f.code === "SUPPLY_RANGE")).toBe(true);
    d.parts[0]!.voltage = 5;
    expect(liveElectrical(d, models).some((f) => f.code === "SUPPLY_RANGE")).toBe(false);
  });
  it("does not turn unknown reference conditions into a hard voltage error", () => {
    const d: ArchiveData = {
      parts: [part("s", "power-source", { voltage: 3.3 }), part("t", "lm35")],
      wires: [],
    };
    d.wires = [wire(d, "v", "s", "PLUS", "t", "VS")];
    const r = liveElectrical(d, models);
    expect(r.some((f) => f.code === "SUPPLY_RANGE")).toBe(false);
    expect(r.find((f) => f.code === "INCOMPLETE_GROUND")?.state).toBe("incomplete");
    expect(r.some((f) => f.severity === "error")).toBe(false);
  });
  it("does not close a resistor path as an ideal wire", () => {
    const d: ArchiveData = {
      parts: [
        part("s", "power-source", { voltage: 5 }),
        part("r", "resistor-220", { resistance: 220 }),
      ],
      wires: [],
    };
    d.wires = [wire(d, "a", "s", "PLUS", "r", "P1"), wire(d, "b", "s", "MINUS", "r", "P2")];
    expect(liveElectrical(d, models).some((f) => f.code === "SHORT")).toBe(false);
  });
  it("distinguishes open and declared closed switch paths", () => {
    const d: ArchiveData = {
      parts: [
        part("s", "power-source", { voltage: 5 }),
        part("sw", "power-switch", { enabled: false }),
      ],
      wires: [],
    };
    d.wires = [wire(d, "a", "s", "PLUS", "sw", "IN"), wire(d, "b", "s", "MINUS", "sw", "OUT")];
    expect(liveElectrical(d, models).some((f) => f.code === "SHORT")).toBe(false);
    d.parts[1]!.enabled = true;
    expect(liveElectrical(d, models).some((f) => f.code === "SHORT")).toBe(true);
  });
  it("does not merge independent source grounds", () => {
    const d: ArchiveData = {
      parts: [
        part("a", "power-source", { voltage: 5 }),
        part("b", "power-source", { voltage: 3.3 }),
      ],
      wires: [],
    };
    d.wires = [wire(d, "x", "a", "PLUS", "b", "MINUS")];
    expect(liveElectrical(d, models).some((f) => f.code === "SHORT")).toBe(false);
  });
});

describe("voltage edits are checked immediately without a server", () => {
  it("flags 100V on an UNO supply net, identifies both wires, and clears after correcting to 5V", () => {
    const d: ArchiveData = {
      parts: [part("u", "arduino-uno"), part("s", "power-source", { voltage: 5 })],
      wires: [],
    };
    d.wires = [
      wire(d, "positive", "s", "PLUS", "u", "5V"),
      wire(d, "return", "s", "MINUS", "u", "GND1"),
    ];
    expect(liveElectrical(d, models).some((f) => f.code === "SCOPE")).toBe(false);
    d.parts[1]!.voltage = 100;
    const scope = liveElectrical(d, models).find((f) => f.code === "SCOPE");
    expect(scope?.severity).toBe("error");
    expect(scope?.wireIds).toEqual(expect.arrayContaining(["positive", "return"]));
    expect(scope?.pins).toEqual(expect.arrayContaining(["u:5V", "s:PLUS", "u:GND1", "s:MINUS"]));
    expect(liveElectrical(d, models).some((f) => f.code === "NOMINAL_RAIL_MISMATCH")).toBe(true);
    d.parts[1]!.voltage = 5;
    expect(
      liveElectrical(d, models).some((f) => ["SCOPE", "NOMINAL_RAIL_MISMATCH"].includes(f.code)),
    ).toBe(false);
  });
  it("warns about a 9V source on the nominal 5V rail instead of calling it compatible", () => {
    const d: ArchiveData = {
      parts: [part("u", "arduino-uno"), part("s", "power-source", { voltage: 9 })],
      wires: [],
    };
    d.wires = [wire(d, "p", "s", "PLUS", "u", "5V"), wire(d, "g", "s", "MINUS", "u", "GND1")];
    expect(liveElectrical(d, models).find((f) => f.code === "NOMINAL_RAIL_MISMATCH")?.state).toBe(
      "conditional",
    );
  });
});

it("offers documented variants for their exact model only", async () => {
  const { electricalVariantOptions } = await import("../../../../shared/circuits/electrical-live");
  expect(
    electricalVariantOptions("arduino-nano").some((v) => v.id === "arduino-nano-official"),
  ).toBe(true);
  expect(
    electricalVariantOptions("arduino-nano").some((v) => v.id === "arduino-uno-official"),
  ).toBe(false);
  expect(electricalVariantOptions("arduino-nano", 99)).toEqual([]);
  expect(electricalVariantOptions("not-a-component")).toEqual([]);
});
