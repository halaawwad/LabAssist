import * as THREE from "three";
import { act, renderHook } from "@testing-library/react";
import { CATALOG_MAP, pinLocal, type PartDef } from "@/lib/lab/catalog";
import { checkWireFit, connectorFor } from "@/lib/lab/wireCompatibility";
import { validate } from "@/lib/lab/validate";
import { useProject } from "@/lib/lab/useProject";
import type { CircuitData, PinRef, Wire } from "@/lib/lab/types";
import {
  normalizeGeneratedDefinition,
  resolvePinIndex,
  reconcileIndexedWires,
} from "../../../../shared/lab/generatedComponent";
import {
  ARDUINO_NANO,
  DS18B20_PROBE,
  HC_SR04,
  LEGACY_PUMP,
  SCREW_TERMINAL,
} from "./fixtures/generatedComponents";

const fixtures = [ARDUINO_NANO, HC_SR04, DS18B20_PROBE, SCREW_TERMINAL, LEGACY_PUMP];
beforeAll(() => {
  for (const def of fixtures) CATALOG_MAP[def.id] = normalizeGeneratedDefinition(def);
});
afterAll(() => {
  for (const def of fixtures) delete CATALOG_MAP[def.id];
});

const pinIndex = (type: string, name: string) =>
  CATALOG_MAP[type]!.pins.findIndex((pin) => pin.name === name);
const ref = (partId: string, type: string, name: string): PinRef => {
  const index = pinIndex(type, name);
  expect(index).toBeGreaterThanOrEqual(0);
  return {
    partId,
    pin: index,
    ...(CATALOG_MAP[type]!.pins[index]!.id ? { pinId: CATALOG_MAP[type]!.pins[index]!.id! } : {}),
  };
};
const parts = [
  { id: "uno", type: "arduino-uno", x: 0, z: 0, rot: 0 },
  { id: "hc", type: HC_SR04.id, x: 6, z: 0, rot: 0 },
  { id: "nano", type: ARDUINO_NANO.id, x: 0, z: 6, rot: 0 },
  { id: "probe", type: DS18B20_PROBE.id, x: 8, z: 6, rot: 0 },
  { id: "block", type: SCREW_TERMINAL.id, x: -6, z: 0, rot: 0 },
  { id: "pump", type: LEGACY_PUMP.id, x: -6, z: 6, rot: 0 },
];
const circuit = (wires: Omit<Wire, "id" | "color">[]): CircuitData => ({
  parts,
  wires: wires.map((wire, i) => ({ id: `w${i}`, color: "#e5484d", ...wire })),
});

describe("dynamic connector resolution", () => {
  it("reads generated connectors from the definition, with no per-model registration", () => {
    expect(connectorFor(HC_SR04.id, pinIndex(HC_SR04.id, "VCC"))).toBe("header");
    expect(connectorFor(ARDUINO_NANO.id, pinIndex(ARDUINO_NANO.id, "D13"))).toBe("header");
    expect(connectorFor(SCREW_TERMINAL.id, 0)).toBe("terminal");
    expect(connectorFor(DS18B20_PROBE.id, 0)).toBe("solder");
    // An older definition without the contract has no reliable connector: it stays blocked.
    expect(connectorFor(LEGACY_PUMP.id, 0)).toBe("unknown");
    // Built-in components keep their existing resolution.
    expect(connectorFor("arduino-uno", 0)).toBe("socket");
  });

  it("fits existing ↔ generated and generated ↔ generated wires by connector type", () => {
    const data = circuit([]);
    const uno5v = ref("uno", "arduino-uno", "5V");
    const hcVcc = ref("hc", HC_SR04.id, "VCC");
    const nanoD2 = ref("nano", ARDUINO_NANO.id, "D2");
    const hcEcho = ref("hc", HC_SR04.id, "Echo");
    // Uno socket needs a male end; the HC-SR04 header needs a female end.
    expect(checkWireFit(data, uno5v, hcVcc, "jumper-mf")).toMatchObject({ ok: true });
    expect(checkWireFit(data, hcVcc, uno5v, "jumper-fm")).toMatchObject({ ok: true });
    expect(checkWireFit(data, uno5v, hcVcc, "jumper-mm")).toMatchObject({
      ok: false,
      suggested: "jumper-mf",
    });
    // Two male headers: female–female jumper.
    expect(checkWireFit(data, hcEcho, nanoD2, "jumper-ff")).toMatchObject({ ok: true });
    expect(checkWireFit(data, hcEcho, nanoD2, "jumper-ff").electrical).toBeUndefined();
    // Screw terminal takes a stripped power wire.
    expect(
      checkWireFit(
        data,
        ref("block", SCREW_TERMINAL.id, "1"),
        ref("uno", "arduino-uno", "GND1"),
        "power",
      ),
    ).toMatchObject({ ok: true });
    // A legacy generated pin still cannot be connected.
    expect(checkWireFit(data, { partId: "pump", pin: 0 }, uno5v, "jumper-mm")).toMatchObject({
      ok: false,
      title: "Connector needs checking",
    });
  });

  it("allows an undocumented terminal physically but never calls it compatible", () => {
    const fit = checkWireFit(
      circuit([]),
      { partId: "probe", pin: 0 },
      ref("uno", "arduino-uno", "D2"),
      "power",
    );
    expect(fit).toMatchObject({
      ok: true,
      electrical: "unconfirmed",
      title: "Electrical compatibility cannot be confirmed",
    });
    expect(fit.message).toMatch(/not confirmed as electrically safe/);
  });
});

describe("electrical validation with generated components", () => {
  const hcToUno = () => [
    { from: ref("hc", HC_SR04.id, "VCC"), to: ref("uno", "arduino-uno", "5V") },
    { from: ref("hc", HC_SR04.id, "GND"), to: ref("uno", "arduino-uno", "GND1") },
    { from: ref("hc", HC_SR04.id, "Trig"), to: ref("uno", "arduino-uno", "D9") },
    { from: ref("hc", HC_SR04.id, "Echo"), to: ref("uno", "arduino-uno", "D10") },
  ];
  it("accepts a known compatible HC-SR04 ↔ Arduino Uno circuit", () => {
    const result = validate(circuit(hcToUno()));
    expect(result.badWires).toBe(0);
    expect(result.okWires).toBe(4);
    expect(result.unconfirmedWires).toBe(0);
    expect(
      result.issues.filter((issue) => issue.severity === "error" && issue.partIds.includes("hc")),
    ).toEqual([]);
    expect(result.issues.find((issue) => issue.partIds[0] === "hc")?.message).toMatch(
      /HC-SR04: Some dimensions estimated; pin functions documented\./,
    );
  });

  it("reports known incompatibilities from generated pin metadata", () => {
    const signalToGround = validate(
      circuit([{ from: ref("hc", HC_SR04.id, "Trig"), to: ref("uno", "arduino-uno", "GND1") }]),
    );
    expect(signalToGround.issues).toContainEqual(
      expect.objectContaining({ type: "Wrong Pin Type", severity: "error" }),
    );
    const short = validate(
      circuit([
        { from: ref("nano", ARDUINO_NANO.id, "5V"), to: ref("nano", ARDUINO_NANO.id, "GND") },
      ]),
    );
    expect(short.issues).toContainEqual(expect.objectContaining({ type: "Short Circuit" }));
    const powerToSignal = validate(
      circuit([{ from: ref("uno", "arduino-uno", "5V"), to: ref("hc", HC_SR04.id, "Echo") }]),
    );
    expect(powerToSignal.badWires).toBe(1);
  });

  it("marks wires to undocumented terminals as unconfirmed, neither correct nor faulty", () => {
    const result = validate(
      circuit([{ from: { partId: "probe", pin: 0 }, to: ref("uno", "arduino-uno", "D2") }]),
    );
    expect(result).toMatchObject({ okWires: 0, badWires: 0, unconfirmedWires: 1 });
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        severity: "warning",
        message: expect.stringMatching(/cannot be confirmed/),
      }),
    );
  });

  it("reports a wire whose endpoint no longer exists instead of failing", () => {
    const result = validate(
      circuit([{ from: { partId: "hc", pin: 99 }, to: ref("uno", "arduino-uno", "5V") }]),
    );
    expect(result.badWires).toBe(1);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        severity: "error",
        message: expect.stringMatching(/no longer exists on HC-SR04/),
      }),
    );
  });
});

describe("pin identity, transforms and persistence", () => {
  it("keeps stable pin ids and follows them if a replacement model reorders pins", () => {
    const hc = CATALOG_MAP[HC_SR04.id]!;
    const saved = ref("hc", HC_SR04.id, "Echo");
    expect(saved.pinId).toBe("t3-echo");
    const reordered = { ...hc, pins: [...hc.pins].reverse() };
    expect(resolvePinIndex(reordered, saved)).toBe(
      reordered.pins.findIndex((pin) => pin.name === "Echo"),
    );
    expect(resolvePinIndex(hc, { pin: 0, pinId: "removed-terminal" })).toBeNull();
    const [missing] = reconcileIndexedWires(
      [{ from: 0, fromPin: 0, fromPinId: "removed-terminal", to: 1, toPin: 0 }],
      (i) => (i === 0 ? hc : undefined),
    );
    expect(missing!.fromPin).toBe(-1);
    expect(missing!.fromPinId).toBe("removed-terminal");
    expect(resolvePinIndex(hc, { pin: 7 })).toBeNull();
    expect(resolvePinIndex(hc, { pin: 1 })).toBe(1);
  });

  it("moves and rotates the attachment point with its component as the lab engine does", () => {
    const def = CATALOG_MAP[HC_SR04.id] as PartDef;
    const index = pinIndex(HC_SR04.id, "Trig");
    const local = new THREE.Vector3(...pinLocal(def, index));
    // The engine places pins inside the part group and sets position/rotation.y = -rot·π/2.
    const group = new THREE.Group();
    const target = new THREE.Object3D();
    target.position.copy(local);
    group.add(target);
    for (const [x, z, rot] of [
      [6, 0, 0],
      [2, -3, 1],
      [-4, 5, 3],
    ] as const) {
      group.position.set(x, 0, z);
      group.rotation.y = (-rot * Math.PI) / 2;
      group.updateMatrixWorld(true);
      const expected = local
        .clone()
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), (-rot * Math.PI) / 2)
        .add(new THREE.Vector3(x, 0, z));
      expect(target.getWorldPosition(new THREE.Vector3()).distanceTo(expected)).toBeLessThan(1e-9);
    }
  });

  it("saves and restores generated wiring with colours and pin ids", async () => {
    vi.stubEnv("VITE_AUTH_MODE", "demo");
    localStorage.clear();
    const { result, unmount } = renderHook(() => useProject());
    const wire: Wire = {
      id: "gw",
      from: ref("hc", HC_SR04.id, "Echo"),
      to: ref("nano", ARDUINO_NANO.id, "D2"),
      color: "#3e9bf0",
      type: "jumper-ff",
    };
    act(() => result.current.edit(() => ({ parts, wires: [wire] })));
    act(() =>
      result.current.edit((data) => ({
        ...data,
        wires: data.wires.map((w) => ({ ...w, color: "#8e4ec6" })),
      })),
    );
    await act(async () => {
      await result.current.save();
    });
    unmount();
    const restored = renderHook(() => useProject()).result.current.active.data;
    expect(restored.wires).toEqual([{ ...wire, color: "#8e4ec6" }]);
    // Deleting the wire is an ordinary edit.
    const second = renderHook(() => useProject());
    act(() => second.result.current.edit((data) => ({ ...data, wires: [] })));
    expect(second.result.current.active.data.wires).toEqual([]);
  });
});
