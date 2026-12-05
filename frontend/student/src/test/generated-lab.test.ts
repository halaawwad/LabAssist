import { describe, expect, it } from "vitest";
import { CATALOG_MAP, pinLocal } from "@/lib/lab/catalog";
import { validate } from "@/lib/lab/validate";
import { buildModel } from "@/lib/lab/models";
import * as THREE from "three";

describe("generated virtual lab safety", () => {
  it("reuses motor and fan geometry for generated fan actuators", () => {
    const definition = {
      id: "generated-fan",
      name: "ventilation fan",
      category: "Actuators" as const,
      w: 4,
      d: 4,
      h: 0.4,
      color: "#336655",
      vMax: 12,
      draw: 0,
      pins: [
        { name: "VCC", kind: "power" as const, dir: "in" as const },
        { name: "GND", kind: "ground" as const, dir: "in" as const },
      ],
    };
    const model = buildModel(definition);
    const bladeAssembly = model.children.find(
      (child) => child instanceof THREE.Group && child.children.length === 3,
    );
    expect(bladeAssembly).toBeDefined();
    expect(definition.id).toBe("generated-fan");
  });
  it("always warns that a generated pinout is unverified", () => {
    const id = "generated-test";
    CATALOG_MAP[id] = {
      id,
      name: "Generated part",
      category: "Sensors",
      w: 2,
      d: 2,
      h: 0.36,
      color: "#247b68",
      vMax: 3.3,
      draw: 0,
      pins: [{ name: "GND", kind: "ground", dir: "in" }],
    };
    try {
      const result = validate({ parts: [{ id: "p", type: id, x: 0, z: 0, rot: 0 }], wires: [] });
      expect(
        result.issues.some(
          (issue) => issue.severity === "warning" && /unverified/i.test(issue.message),
        ),
      ).toBe(true);
    } finally {
      delete CATALOG_MAP[id];
    }
  });

  it("uses stored DIP numbering for generated wire targets", () => {
    const definition = {
      id: "generated-ne555",
      name: "NE555P",
      category: "Microcontrollers" as const,
      w: 0.635,
      d: 0.981,
      h: 0.457,
      color: "#000000",
      vMax: 16,
      draw: 0,
      pins: Array.from({ length: 8 }, (_, i) => ({
        name: `P${i + 1}`,
        kind: "digital" as const,
        dir: "io" as const,
        physicalNumber: i + 1,
      })),
      spec: {
        physical: {
          modelType: "generic",
          packageType: "through-hole" as const,
          shape: "box",
          dimensionsMm: { width: 6.35, depth: 9.81, height: 4.57 },
          color: "#000000",
          material: "plastic",
          connectors: [{ type: "8-pin DIP", location: "Through-hole" }],
          features: [],
        },
      },
    };
    const positions = definition.pins.map((_, i) => pinLocal(definition, i));
    expect(new Set(positions.map((position) => position.join(","))).size).toBe(8);
    expect(positions.slice(0, 4).every((position) => position[0] < 0)).toBe(true);
    expect(positions.slice(4).every((position) => position[0] > 0)).toBe(true);
  });
});
