import { describe, expect, it } from "vitest";
import { buildModel } from "@/lib/lab/models";
import type { PartDef } from "@/lib/lab/catalog";
import * as THREE from "three";

function definition(type: string): PartDef {
  return {
    id: `generated-${type}`,
    name: type,
    category: "Actuators",
    w: 4,
    d: 4,
    h: 1,
    color: "#333333",
    vMax: 0,
    draw: 0,
    pins: [],
    spec: {
      physical: {
        modelType: type,
        shape: type === "cable" ? "flexible" : "box",
        dimensionsMm: { width: 40, depth: 40, height: 10 },
        color: "#333333",
        material: "unknown",
        connectors: [],
        features: [],
      },
    },
  };
}
const geometries = (part: THREE.Group) =>
  part.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh).map((c) => c.geometry.type);
describe("generated physical geometry", () => {
  it("builds a flexible jumper cable, not a PCB", () => {
    const kinds = geometries(buildModel(definition("cable")));
    expect(kinds).toContain("TubeGeometry");
    expect(kinds.filter((k) => k === "BoxGeometry")).toHaveLength(2);
  });
  it("builds a framed fan with separate blades and hub", () => {
    const kinds = geometries(buildModel(definition("fan")));
    expect(kinds.filter((k) => k === "BoxGeometry")).toHaveLength(9);
    expect(kinds).toContain("CylinderGeometry");
  });
  it("renders structured visual details at their stored coordinates", () => {
    const d = definition("sensor");
    d.spec!.physical!.elements = [
      {
        kind: "probe",
        xMm: 4,
        yMm: 2,
        zMm: 3,
        widthMm: 2,
        heightMm: 5,
        depthMm: 2,
        color: "#888888",
        rotationDeg: 0,
      },
    ];
    const model = buildModel(d);
    // Stored at the legacy 10 mm/unit scale (4 mm, 3 mm); placed at the lab scale (20 mm/unit).
    expect(model.children.some((c) => c.position.x === 4 / 20 && c.position.z === 3 / 20)).toBe(
      true,
    );
  });
  it("builds hollow tubing without a circuit board", () => {
    const kinds = geometries(buildModel(definition("tube")));
    expect(kinds).toContain("CylinderGeometry");
    expect(kinds.filter((k) => k === "RingGeometry")).toHaveLength(2);
    expect(kinds).not.toContain("BoxGeometry");
  });
  it("builds a pump with a housing and inlet/outlet", () => {
    const kinds = geometries(buildModel(definition("pump")));
    expect(kinds.filter((k) => k === "CylinderGeometry")).toHaveLength(5);
    expect(kinds).toContain("BoxGeometry");
  });
  it("uses the existing breakout builder for an electronic PCB", () => {
    const kinds = geometries(buildModel(definition("pcb")));
    expect(kinds.filter((k) => k === "BoxGeometry").length).toBeGreaterThan(2);
    expect(kinds).not.toContain("TubeGeometry");
  });
  it("does not invent a board for an unknown legacy component", () => {
    const d = definition("unknown");
    delete d.spec;
    expect(buildModel(d).userData["modelUnavailable"]).toBe(true);
  });
});
