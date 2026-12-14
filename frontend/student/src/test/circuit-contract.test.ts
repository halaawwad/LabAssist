import { expect, it } from "vitest";
import {
  circuitDataForServer,
  circuitDataForViewer,
  CircuitIntents,
  type CircuitModel,
} from "../../../../shared/circuits/contracts";
import { archiveDataForViewer } from "../../../../shared/circuits/archive";
const viewer = {
  board: { pins: [{ name: "D2" }, { name: "GND" }] },
  led: { pins: [{ name: "A" }, { name: "K" }] },
};
const models: CircuitModel[] = [
  {
    id: "board",
    version: 2,
    name: "Board",
    definition: {},
    pins: [
      {
        name: "GND",
        index: 0,
        kind: "ground",
        direction: "in",
        connector: "socket",
        voltage: null,
      },
      { name: "D2", index: 1, kind: "digital", direction: "io", connector: "socket", voltage: 5 },
    ],
  },
  {
    id: "led",
    version: 1,
    name: "LED",
    definition: {},
    pins: [
      { name: "K", index: 0, kind: "ground", direction: "in", connector: "header", voltage: null },
      { name: "A", index: 1, kind: "digital", direction: "in", connector: "header", voltage: 2 },
    ],
  },
];
it("round trips pin names instead of assuming renderer/database pin indexes match", () => {
  const data = {
    parts: [
      { id: "b", type: "board", x: 0, z: 0, rot: 3 },
      { id: "l", type: "led", x: 4, z: 2, rot: 1 },
    ],
    wires: [
      {
        id: "w",
        from: { partId: "b", pin: 0 },
        to: { partId: "l", pin: 0 },
        color: "#ff0000",
        ctrl: [2, 1] as [number, number],
      },
    ],
  };
  const stored = circuitDataForServer(data, models, viewer);
  expect(stored.wires[0]!.from.pin).toBe(1);
  expect(stored.wires[0]!.from.pinName).toBe("D2");
  expect(archiveDataForViewer(stored, viewer).wires[0]).toMatchObject(data.wires[0]!);
  expect(stored.parts[0]!.rot).toBe(3);
});
it("rejects unknown component models and pins rather than guessing", () => {
  expect(() =>
    circuitDataForServer(
      { parts: [{ id: "x", type: "unknown", x: 0, z: 0, rot: 0 }], wires: [] },
      models,
      viewer,
    ),
  ).toThrow("verified catalog");
  expect(() =>
    circuitDataForServer(
      {
        parts: [{ id: "x", type: "board", x: 0, z: 0, rot: 0 }],
        wires: [
          {
            id: "w",
            from: { partId: "x", pin: 99 },
            to: { partId: "x", pin: 0 },
            color: "#000000",
          },
        ],
      },
      models,
      viewer,
    ),
  ).toThrow("Unverified");
});

it("maps older unnamed stored endpoints through the exact model revision", () => {
  const data = {
    parts: [
      { id: "b", type: "board", modelVersion: 2, x: 0, z: 0, rot: 0 },
      { id: "l", type: "led", modelVersion: 1, x: 1, z: 0, rot: 0 },
    ],
    wires: [
      { id: "w", from: { partId: "b", pin: 1 }, to: { partId: "l", pin: 1 }, color: "#000000" },
    ],
  };
  const decoded = circuitDataForViewer(data, models, viewer);
  expect(decoded.wires[0]!.from.pin).toBe(0);
  expect(decoded.wires[0]!.from.pinName).toBe("D2");
  expect(decoded.wires[0]!.to.pin).toBe(0);
  expect(() =>
    circuitDataForViewer(
      { ...data, wires: [{ ...data.wires[0]!, from: { partId: "b", pin: 1, pinName: "GND" } }] },
      models,
      viewer,
    ),
  ).toThrow("unverified");
});
it("retries one intent but creates a fresh key after success or different edits", () => {
  let sequence = 0;
  const intents = new CircuitIntents(),
    key = () => String(++sequence),
    a = intents.prepare({ action: "save", id: "a", data: { wires: [], parts: [] } }, key);
  expect(
    intents.prepare({ id: "a", data: { parts: [], wires: [] }, action: "save" }, key).requestKey,
  ).toBe(a.requestKey);
  expect(intents.prepare({ action: "save", id: "b" }, key).requestKey).not.toBe(a.requestKey);
  intents.complete(a);
  expect(
    intents.prepare({ action: "save", id: "a", data: { wires: [], parts: [] } }, key).requestKey,
  ).not.toBe(a.requestKey);
});
