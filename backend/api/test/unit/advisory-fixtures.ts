import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { Model } from "../../src/circuit-advisory/engine";
const raw = JSON.parse(
  readFileSync(resolve(__dirname, "../../../../mobile/assets/data/hardware.json"), "utf8"),
);
export const models: Model[] = raw.models.map((m: any) => ({
  id: m.id,
  version: 1,
  definition: m,
  pins: m.pins.map((p: any, index: number) => ({
    index,
    name: p.name,
    kind: p.kind,
    direction: p.dir,
    connector: "header",
    voltage: p.voltage,
  })),
}));
models.push({
  id: "test-rail",
  version: 1,
  definition: {
    pins: [
      { name: "P1", kind: "passive", internalNet: "strip" },
      { name: "P2", kind: "passive", internalNet: "strip" },
    ],
  },
  pins: [
    { index: 0, name: "P1", kind: "passive", direction: "io" },
    { index: 1, name: "P2", kind: "passive", direction: "io" },
  ],
});
export const part = (id: string, type: string, extra: object = {}) => ({
  id,
  type,
  rot: 0,
  x: 0,
  z: 0,
  ...extra,
});
export function wire(
  parts: ArchiveData["parts"],
  a: string,
  an: string,
  b: string,
  bn: string,
  id = a + an + b + bn,
): ArchiveData["wires"][number] {
  const endpoint = (id: string, name: string) => {
    const p = parts.find((p) => p.id === id)!;
    const pin = models.find((m) => m.id === p.type)!.pins.find((p) => p.name === name);
    if (!pin) throw Error("Fixture pin missing " + p.type + ":" + name);
    return { partId: id, pin: pin.index, pinName: name };
  };
  return {
    id,
    from: endpoint(a, an),
    to: endpoint(b, bn),
    color: "#123456",
    type: "power",
    gauge: 22,
  };
}
export const base = (voltage = 9): ArchiveData => {
  const parts = [part("u", "arduino-uno"), part("b", "power-source", { voltage })];
  return {
    parts,
    wires: [wire(parts, "b", "PLUS", "u", "VIN"), wire(parts, "b", "MINUS", "u", "GND1")],
  };
};
