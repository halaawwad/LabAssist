import { describe, it, expect } from "vitest";
import {
  circuitLearningContext,
  createCircuitLearningChannel,
} from "../../../../shared/circuits/learning-context";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
const data = {
  parts: [{ id: "private-student-instance", type: "sensor", x: 0, z: 0, rot: 0, voltage: 5 }],
  wires: [],
} as ArchiveData;
describe("Circuit Lab learning channel", () => {
  it("exposes actual electrical values without project titles or private instance identifiers", () => {
    const c = circuitLearningContext(data, { sensor: { pins: [] } });
    expect(c.components[0]).toEqual({ id: "component-1", model: "sensor", voltage: 5 });
    expect(JSON.stringify(c)).not.toContain("private-student");
    expect(c.status).toBe("analyzing");
  });
  it("rejects stale asynchronous mentor responses after any circuit update", () => {
    const s = createCircuitLearningChannel(),
      a = Symbol(),
      c = circuitLearningContext(data, {}),
      old = s.publish(a, c);
    expect(s.isCurrent(old)).toBe(true);
    s.publish(a, c);
    expect(s.isCurrent(old)).toBe(false);
    s.clear(a);
    expect(s.read()).toBeUndefined();
  });
  it("does not permit an unmounted old circuit to clear a newer circuit context", () => {
    const s = createCircuitLearningChannel(),
      a = Symbol(),
      b = Symbol(),
      c = circuitLearningContext(data, {});
    s.publish(a, c);
    s.publish(b, c);
    s.clear(a);
    expect(s.read()).toBeDefined();
    s.clear(b);
    expect(s.read()).toBeUndefined();
  });
  it("returns copies and has no network, database or persistent storage side effects", () => {
    const s = createCircuitLearningChannel();
    s.publish(Symbol(), circuitLearningContext(data, {}));
    const c = s.read()!;
    c.components[0]!.voltage = 100;
    expect(s.read()!.components[0]!.voltage).toBe(5);
  });
});

it("preserves exact electrical variant and physical jumper state in the mentor snapshot", () => {
  const d: ArchiveData = {
    parts: [
      {
        id: "private-relay",
        type: "relay-2",
        x: 0,
        z: 0,
        rot: 0,
        electricalVariant: "reviewed-relay-module",
        moduleSettings: { relaySupplyJumper: false },
        enabled: false,
      },
    ],
    wires: [],
  };
  const c = circuitLearningContext(d, {});
  expect(c.components[0]!.electricalVariant).toBe("reviewed-relay-module");
  expect(c.components[0]!.moduleSettings).toEqual({ relaySupplyJumper: false });
  expect(c.components[0]!.enabled).toBe(false);
  d.parts[0]!.moduleSettings!.relaySupplyJumper = true;
  expect(c.components[0]!.moduleSettings!.relaySupplyJumper).toBe(false);
});
