import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  buildModel,
  detailCutouts,
  generatedDimensions,
  layoutFaceDetails,
  placeElement,
  surfaceDetails,
  type SurfaceDetail,
} from "@/lib/lab/models";
import type { PartDef } from "@/lib/lab/catalog";
import {
  LEGACY_MM_PER_SCENE_UNIT,
  MM_PER_SCENE_UNIT,
} from "../../../../shared/lab/generatedComponent";

type Physical = NonNullable<NonNullable<PartDef["spec"]>["physical"]>;

/**
 * A generated definition stored before `geometryScale` existed: millimetres became scene
 * units with /10. The lab converts such definitions once to its own scale (20 mm per
 * unit), so world-space expectations below are written in legacy units through `lab()`.
 */
function generated(
  type: string,
  mm: { width: number; depth: number; height: number },
  extra: Partial<Physical> = {},
): PartDef {
  return {
    id: `generated-${type}`,
    name: type,
    category: "Passive & Input",
    w: mm.width / 10,
    d: mm.depth / 10,
    h: mm.height / 10,
    color: "#475569",
    vMax: 0,
    draw: 0,
    pins: [],
    spec: {
      physical: {
        modelType: type,
        shape: "box",
        dimensionsMm: mm,
        color: "#475569",
        material: "metal",
        connectors: [],
        features: [],
        ...extra,
      },
    },
  };
}
const bounds = (model: THREE.Object3D) => new THREE.Box3().setFromObject(model);
/** Legacy (mm / 10) scene units expressed at the lab scale. */
const lab = (legacyUnits: number) => (legacyUnits * LEGACY_MM_PER_SCENE_UNIT) / MM_PER_SCENE_UNIT;
const meshes = (model: THREE.Object3D) => {
  const found: THREE.Mesh[] = [];
  model.traverse((child) => {
    if (child instanceof THREE.Mesh) found.push(child);
  });
  return found;
};
const worldCenter = (mesh: THREE.Mesh) => {
  mesh.updateWorldMatrix(true, false);
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
};
const darkFloors = (model: THREE.Object3D) =>
  meshes(model).filter(
    (mesh) => (mesh.material as THREE.MeshStandardMaterial).color?.getHexString() === "0c0f11",
  );

describe("generated part dimensions", () => {
  it("maps width to X, height to Y and depth to Z for a box", () => {
    const dims = generatedDimensions(generated("generic", { width: 100, depth: 70, height: 30 }));
    expect([dims.w, dims.h, dims.d]).toEqual([10, 3, 7]);
    expect(dims.lengthAxis).toBe("x");
  });

  it("takes an elongated part's length from its largest dimension, whichever field holds it", () => {
    const inHeight = generatedDimensions(generated("tube", { width: 10, depth: 8, height: 100 }));
    expect(inHeight).toMatchObject({ length: 10, lengthAxis: "y", crossH: 1, crossD: 0.8 });
    const inWidth = generatedDimensions(generated("tube", { width: 100, depth: 8, height: 10 }));
    expect(inWidth).toMatchObject({ length: 10, lengthAxis: "x", crossH: 1, crossD: 0.8 });
    const inDepth = generatedDimensions(generated("cable", { width: 5, depth: 90, height: 4 }));
    expect(inDepth).toMatchObject({ length: 9, lengthAxis: "z", crossH: 0.4, crossD: 0.5 });
  });

  it("caps very long parts to the lab's maximum span", () => {
    expect(
      generatedDimensions(generated("cable", { width: 5, depth: 5, height: 300 })).length,
    ).toBe(12);
  });

  it("lays a tube along X whether the length arrived as width or height", () => {
    for (const mm of [
      { width: 10, depth: 10, height: 100 },
      { width: 100, depth: 10, height: 10 },
    ]) {
      const box = bounds(buildModel(generated("tube", mm)));
      expect(box.max.x - box.min.x).toBeCloseTo(lab(10), 2);
      expect(box.max.y - box.min.y).toBeCloseTo(lab(1), 2);
      expect(box.min.y).toBeCloseTo(0, 5);
    }
  });

  it("keeps a cable and a pump inside their stated length", () => {
    const cable = bounds(
      buildModel(
        generated(
          "cable",
          { width: 5, depth: 5, height: 100 },
          {
            connectors: [
              { type: "male", location: "end" },
              { type: "female", location: "end" },
            ],
          },
        ),
      ),
    );
    expect(cable.max.x).toBeLessThanOrEqual(lab(5) + 1e-6);
    expect(cable.min.x).toBeGreaterThanOrEqual(lab(-5) - 1e-6);
    const pump = bounds(buildModel(generated("pump", { width: 35, depth: 35, height: 55 })));
    expect(pump.max.x).toBeLessThanOrEqual(lab(2.75 + 0.03));
    expect(pump.min.x).toBeGreaterThanOrEqual(lab(-2.75 - 0.03));
    expect(pump.max.y).toBeLessThanOrEqual(lab(3.5) + 1e-6);
  });

  it("sizes a motor, capacitor and switch from their given dimensions", () => {
    const lying = bounds(buildModel(generated("motor", { width: 60, depth: 24, height: 24 })));
    expect(lying.max.x - lying.min.x).toBeCloseTo(lab(6), 2);
    expect(lying.max.y).toBeCloseTo(lab(2.4), 2);
    const standing = bounds(buildModel(generated("motor", { width: 30, depth: 30, height: 40 })));
    expect(standing.max.y).toBeCloseTo(lab(4), 2);
    expect(standing.max.x - standing.min.x).toBeCloseTo(lab(3), 2);
    const capacitor = bounds(
      buildModel(generated("capacitor", { width: 16, depth: 16, height: 30 })),
    );
    expect(capacitor.max.y).toBeCloseTo(lab(3), 2);
    expect(capacitor.max.x - capacitor.min.x).toBeCloseTo(lab(1.6), 1);
    const button = bounds(buildModel(generated("switch", { width: 20, depth: 20, height: 12 })));
    expect(button.max.y).toBeCloseTo(lab(1.2), 2);
    expect(button.max.x - button.min.x).toBeCloseTo(lab(2), 2);
  });

  it("takes PCB thickness from the smallest dimension", () => {
    const board = (height: number) => {
      const model = buildModel(generated("pcb", { width: 40, depth: 25, height }));
      const slab = meshes(model).find((mesh) => mesh.geometry.type === "ExtrudeGeometry")!;
      slab.geometry.computeBoundingBox();
      return slab.geometry.boundingBox!.max.z - slab.geometry.boundingBox!.min.z;
    };
    expect(board(1)).toBeCloseTo(0.1, 5);
    expect(board(1.6)).toBeCloseTo(0.16, 5);
    expect(board(8)).toBeCloseTo(0.16, 5);
  });
});

describe("generated element placement", () => {
  const element = (x: number, y: number, z: number, size = 4, rotationDeg = 0) => ({
    kind: "chip" as const,
    xMm: x,
    yMm: y,
    zMm: z,
    widthMm: size,
    heightMm: 2,
    depthMm: size / 2,
    color: "#111111",
    rotationDeg,
  });

  it("measures from the part centre with Y up", () => {
    expect(placeElement(element(10, 0, -5), { w: 4, h: 2, d: 3 })).toEqual([1, 1, -0.5]);
    expect(placeElement(element(0, 10, 0), { w: 4, h: 2, d: 3 })[1]).toBeCloseTo(2, 6);
  });

  it("clamps elements that would float outside the part", () => {
    const [x, y, z] = placeElement(element(500, 400, -300), { w: 4, h: 2, d: 3 });
    expect(x).toBeCloseTo(2 - 0.2, 6);
    expect(z).toBeCloseTo(-1.5 + 0.1, 6);
    expect(y).toBeCloseTo(2 + 0.1, 6);
    expect(placeElement(element(0, -400, 0), { w: 4, h: 2, d: 3 })[1]).toBeCloseTo(0.1, 6);
  });

  it("uses the rotated footprint when clamping", () => {
    expect(placeElement(element(500, 0, 0, 4, 90), { w: 4, h: 2, d: 3 })[0]).toBeCloseTo(
      2 - 0.1,
      6,
    );
  });

  it("keeps a stray element on the drawn part", () => {
    const part = generated(
      "sensor",
      { width: 30, depth: 20, height: 10 },
      {
        elements: [
          {
            kind: "chip",
            xMm: 900,
            yMm: 900,
            zMm: 900,
            widthMm: 4,
            heightMm: 1,
            depthMm: 4,
            color: "#111111",
            rotationDeg: 0,
          },
        ],
      },
    );
    const box = bounds(buildModel(part));
    expect(box.max.x).toBeLessThanOrEqual(lab(1.5) + 1e-6);
    expect(box.max.z).toBeLessThanOrEqual(lab(1) + 1e-6);
    expect(box.max.y).toBeLessThanOrEqual(lab(1 + 0.1) + 1e-6);
  });
});

describe("generated surface details", () => {
  it("reads vents, ports, terminals, switches and knobs from features and connectors", () => {
    const details = surfaceDetails({
      features: [
        "Ventilation slots on top",
        "Voltage adjustment potentiometer",
        "Switching-mode design",
        "Rubber feet on the bottom",
      ],
      connectors: [
        { type: "5-position screw terminal block", location: "front" },
        { type: "USB-C", location: "rear panel" },
        { type: "DC barrel jack", location: "left side" },
        { type: "Rocker power switch", location: "side" },
      ],
    });
    expect(details).toEqual<SurfaceDetail[]>([
      { kind: "vent", face: "top", count: 6 },
      { kind: "knob", face: "front", count: 1 },
      { kind: "terminal", face: "front", count: 5 },
      { kind: "usb", face: "back", count: 1 },
      { kind: "dc-jack", face: "left", count: 1 },
      { kind: "switch", face: "right", count: 1 },
    ]);
  });

  it("defaults to the front face and ignores the bottom", () => {
    expect(surfaceDetails({ features: ["2 USB ports"], connectors: [] })).toEqual([
      { kind: "usb", face: "front", count: 2 },
    ]);
    expect(surfaceDetails({ features: ["vent slots on the underside"], connectors: [] })).toEqual(
      [],
    );
    expect(surfaceDetails(undefined)).toEqual([]);
  });

  it("does not mistake switch-mode or switching supplies for a switch", () => {
    expect(
      surfaceDetails({
        features: ["switch-mode power supply", "switching regulator"],
        connectors: [],
      }),
    ).toEqual([]);
  });

  it("fits every detail inside its face, proportional to the face", () => {
    const details: SurfaceDetail[] = [
      { kind: "vent", face: "front", count: 8 },
      { kind: "terminal", face: "front", count: 5 },
      { kind: "usb", face: "front", count: 1 },
      { kind: "dc-jack", face: "front", count: 1 },
      { kind: "switch", face: "front", count: 1 },
      { kind: "knob", face: "front", count: 1 },
    ];
    for (const [width, height] of [
      [10, 3],
      [3, 1],
      [1.2, 0.4],
    ] as const) {
      const placements = layoutFaceDetails(details, width, height);
      expect(placements).toHaveLength(details.length);
      for (const p of placements) {
        expect(p.x - p.width / 2).toBeGreaterThanOrEqual(-width / 2);
        expect(p.x + p.width / 2).toBeLessThanOrEqual(width / 2);
        expect(p.y - p.height / 2).toBeGreaterThanOrEqual(-height / 2);
        expect(p.y + p.height / 2).toBeLessThanOrEqual(height / 2);
        expect(p.width).toBeGreaterThan(0);
      }
    }
    const small = layoutFaceDetails([{ kind: "knob", face: "top", count: 1 }], 1, 1)[0]!;
    const large = layoutFaceDetails([{ kind: "knob", face: "top", count: 1 }], 2, 2)[0]!;
    expect(large.width).toBeCloseTo(small.width * 2, 6);
  });

  it("cuts one slot per vent and keeps slots inside the vent area", () => {
    const [vent] = layoutFaceDetails([{ kind: "vent", face: "top", count: 6 }], 8, 5);
    const cuts = detailCutouts(vent!);
    expect(cuts).toHaveLength(6);
    for (const cut of cuts) {
      expect(cut.x - cut.width / 2).toBeGreaterThanOrEqual(vent!.x - vent!.width / 2 - 1e-9);
      expect(cut.x + cut.width / 2).toBeLessThanOrEqual(vent!.x + vent!.width / 2 + 1e-9);
    }
    expect(detailCutouts({ kind: "knob", count: 1, x: 0, y: 0, width: 1, height: 1 })).toEqual([]);
    expect(
      detailCutouts({ kind: "dc-jack", count: 1, x: 0, y: 0, width: 1, height: 1 })[0]!.shape,
    ).toBe("round");
  });
});

describe("generated power supply model", () => {
  const supply = () =>
    generated(
      "generic",
      { width: 100, depth: 70, height: 30 },
      {
        features: ["Ventilation slots on top"],
        connectors: [
          { type: "5-position screw terminal block", location: "front" },
          { type: "DC jack", location: "rear" },
        ],
        elements: [
          {
            kind: "mounting-hole",
            xMm: 40,
            yMm: 15,
            zMm: 25,
            widthMm: 4,
            heightMm: 1,
            depthMm: 4,
            color: "#000000",
            rotationDeg: 0,
          },
        ],
      },
    );

  it("sinks vent, jack and mounting-hole floors below the surface instead of stacking them on top", () => {
    const model = buildModel(supply());
    const floors = darkFloors(model).map(worldCenter);
    const top = floors.filter((center) => center.y > lab(2));
    const back = floors.filter((center) => center.z < lab(-3));
    expect(top.length).toBe(7); // six vent slots and one mounting hole
    expect(back.length).toBe(1);
    for (const center of top) expect(center.y).toBeLessThan(lab(3));
    for (const center of back) expect(center.z).toBeGreaterThan(lab(-3.5));
    expect(meshes(model).filter((mesh) => mesh.geometry.type === "ExtrudeGeometry")).toHaveLength(
      2,
    );
  });

  it("keeps the enclosure at its stated size and puts terminals on the front face", () => {
    const model = buildModel(supply());
    const box = bounds(model);
    expect(box.min.x).toBeCloseTo(lab(-5), 5);
    expect(box.max.x).toBeCloseTo(lab(5), 5);
    expect(box.max.y).toBeCloseTo(lab(3), 5);
    const front = model.getObjectByName("generated-face-front")!;
    expect(front).toBeDefined();
    const screws = meshes(front).filter((mesh) => mesh.geometry.type === "CylinderGeometry");
    expect(screws).toHaveLength(5);
    for (const screw of screws) expect(worldCenter(screw).z).toBeGreaterThan(lab(3.5));
  });

  it("leaves a plain generic box unchanged when no details are given", () => {
    const model = buildModel(generated("generic", { width: 40, depth: 30, height: 15 }));
    expect(model.children).toHaveLength(1);
    expect((model.children[0] as THREE.Mesh).geometry.type).toBe("BoxGeometry");
  });
});
