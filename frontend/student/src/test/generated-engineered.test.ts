import * as THREE from "three";
import { pinLocal, type PartDef } from "@/lib/lab/catalog";
import { buildModel } from "@/lib/lab/models";
import type { Engineering } from "../../../../shared/lab/generatedComponent";
import {
  MM_PER_SCENE_UNIT,
  DIP_STANDARD,
  dipPinCount,
  engineeringOf,
  generatedStatusText,
  normalizeGeneratedDefinition,
} from "../../../../shared/lab/generatedComponent";
import {
  ALL_ENGINEERED,
  ARDUINO_NANO,
  DS18B20_PROBE,
  HC_SR04,
  LEGACY_PUMP,
  NE555P,
  SCREW_TERMINAL,
  SG90,
} from "./fixtures/generatedComponents";

const norm = (def: PartDef) => normalizeGeneratedDefinition(def);
const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);
/** Millimetres to scene units. */
const u = (mm: number) => mm / MM_PER_SCENE_UNIT;

it("builds an open axial fan from an incomplete engineering record", () => {
  const fan = structuredClone(SG90);
  fan.spec!.physical!.modelType = "fan";
  const engineering = fan.engineering as Engineering;
  engineering.features = [];
  engineering.markings = [];
  engineering.dimensions.width.valueMm = 40;
  engineering.dimensions.height.valueMm = 40;
  engineering.dimensions.depth.valueMm = 28;
  const model = buildModel(fan);
  const frame = model.getObjectByName("fan-frame-openings") as THREE.Mesh;
  expect(frame).toBeDefined();
  expect(model.getObjectByName("fan-hub")).toBeDefined();
  expect(model.children.filter((child) => child.name === "fan-blade")).toHaveLength(5);
  const shapes = (frame.geometry as THREE.ExtrudeGeometry).parameters.shapes as THREE.Shape;
  expect(shapes.holes).toHaveLength(5);
  expect(model.userData["visualApproximation"]).toContain("estimated");
});

it("cuts an evidenced front-to-back opening through a composed body", () => {
  const component = structuredClone(SG90);
  const engineering = component.engineering as Engineering;
  const body = engineering.bodies[0]!;
  body.shape = "box";
  body.cutouts = [
    {
      kind: "opening",
      shape: "cylinder",
      positionMm: { x: 0, y: 0, z: 0 },
      sizeMm: {
        width: body.sizeMm.width * 0.4,
        height: body.sizeMm.height * 0.4,
        depth: body.sizeMm.depth,
      },
    },
  ];
  const mesh = buildModel(component).getObjectByName(`body:${body.id}:through-z`) as THREE.Mesh;
  expect(mesh).toBeDefined();
  expect(
    ((mesh.geometry as THREE.ExtrudeGeometry).parameters.shapes as THREE.Shape).holes,
  ).toHaveLength(1);
});

it("uses Noor's PCB and chip builders with the extracted geometry", () => {
  const model = buildModel(ARDUINO_NANO);
  expect(model.getObjectByName("body:pcb")?.userData["builder"]).toBe("noor-pcb");
  expect(model.getObjectByName("feature:ic:mcu")?.userData["builder"]).toBe("noor-chip");
  expect(norm(ARDUINO_NANO).pins).toHaveLength(ARDUINO_NANO.pins.length);
});

it("routes extracted reusable features, paths and repeated parts through Noor's builders", () => {
  const component = structuredClone(ARDUINO_NANO);
  const engineering = component.engineering as Engineering;
  const template = engineering.features[0]!;
  const base = {
    ...template,
    positionMm: { x: 0, y: 5, z: 0 },
    rotationDeg: { x: 0, y: 0, z: 0 },
    array: null,
    label: null,
  };
  engineering.features = [
    {
      ...base,
      id: "header",
      kind: "female-header",
      shape: "box",
      sizeMm: { width: 10, height: 3, depth: 3 },
      array: { rows: 1, columns: 3, pitchMm: 2.54 },
    },
    {
      ...base,
      id: "smd",
      kind: "resistor",
      shape: "box",
      sizeMm: { width: 2, height: 0.8, depth: 1 },
    },
    {
      ...base,
      id: "cap",
      kind: "capacitor",
      shape: "cylinder",
      sizeMm: { width: 4, height: 7, depth: 4 },
    },
    {
      ...base,
      id: "curve",
      kind: "cable",
      shape: "cylinder",
      pathMm: [
        { x: 0, y: 0, z: 0 },
        { x: 2, y: 3, z: 0 },
        { x: 4, y: 0, z: 0 },
      ],
    },
    {
      ...base,
      id: "repeat",
      kind: "resistor",
      shape: "box",
      sizeMm: { width: 2, height: 0.8, depth: 1 },
      repeat: { count: 3, stepMm: { x: 3, y: 0, z: 0 } },
    },
    {
      ...base,
      id: "ring",
      kind: "other",
      shape: "ring",
      sizeMm: { width: 8, height: 2, depth: 8 },
      innerDiameterMm: 4,
    },
    {
      ...base,
      id: "cone",
      kind: "other",
      shape: "cone",
      sizeMm: { width: 8, height: 4, depth: 8 },
      topDiameterMm: 3,
    },
  ];
  engineering.terminals = [];
  engineering.markings = [];
  const model = buildModel(component);
  expect(model.getObjectByName("feature:female-header:header")?.userData["builder"]).toBe(
    "noor-headers",
  );
  expect(model.getObjectByName("feature:resistor:smd")?.userData["builder"]).toBe("noor-smd");
  expect(model.getObjectByName("feature:capacitor:cap")?.userData["builder"]).toBe(
    "noor-capacitor",
  );
  const curve = model.getObjectByName("feature:cable:curve")!;
  expect(curve.userData["builder"]).toBe("noor-lead");
  expect((curve.children[0]!.children[0] as THREE.Mesh).geometry).toBeInstanceOf(
    THREE.TubeGeometry,
  );
  const repeated = model.getObjectByName("feature:resistor:repeat")!;
  expect(repeated.userData["builder"]).toBe("noor-repeat");
  expect(repeated.children[0]!.children).toHaveLength(3);
  const ring = model.getObjectByName("feature:other:ring")!;
  expect(ring.userData["builder"]).toBe("noor-ring");
  const ringGeometry = (ring.children[0]!.children[0] as THREE.Mesh)
    .geometry as THREE.ExtrudeGeometry;
  expect((ringGeometry.parameters.shapes as THREE.Shape).holes).toHaveLength(1);
  const cone = model.getObjectByName("feature:other:cone")!;
  expect(cone.userData["builder"]).toBe("noor-cone");
  close(
    ((cone.children[0]!.children[0] as THREE.Mesh).geometry as THREE.CylinderGeometry).parameters
      .radiusTop,
    u(1.5),
  );
});

/** World-space boxes of every mesh, expanding instanced meshes into their instances. */
function meshBoxes(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const boxes: { name: string; box: THREE.Box3 }[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) {
      object.geometry.computeBoundingBox();
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, matrix);
        boxes.push({
          name: object.name,
          box: object.geometry
            .boundingBox!.clone()
            .applyMatrix4(matrix.premultiply(object.matrixWorld)),
        });
      }
    } else if (object instanceof THREE.Mesh) {
      object.geometry.computeBoundingBox();
      boxes.push({
        name: object.name,
        box: object.geometry.boundingBox!.clone().applyMatrix4(object.matrixWorld),
      });
    }
  });
  return boxes;
}

describe("generated geometry contract normalisation", () => {
  it("uses the documented dimensions with 1 scene unit = 10 mm on the same axes", () => {
    const nano = norm(ARDUINO_NANO);
    expect(nano.geometry).toBe("engineered");
    close(nano.w, u(45));
    close(nano.d, u(18));
    close(nano.h, u(14.1));
    // The lab's scale: the same footprint as the built-in Arduino Nano (2.25 x 0.9 units).
    close(nano.w, 2.25);
    close(nano.d, 0.9);
  });

  it("lays out a DIP package from its documented pin count, pitch and row spacing", () => {
    expect(dipPinCount("PDIP-8")).toBe(8);
    expect(dipPinCount("DIP28")).toBe(28);
    expect(dipPinCount("SOIC-8")).toBeNull();
    const chip = norm(NE555P);
    const at = (n: number) =>
      pinLocal(
        chip,
        chip.pins.findIndex((pin) => pin.physicalNumber === n),
      );
    // Pin 1 front-left (+Z row, notch toward −X); numbering runs counter-clockwise.
    expect(at(1)[0]).toBeLessThan(0);
    expect(at(1)[2]).toBeGreaterThan(0);
    for (const n of [1, 2, 3]) close(at(n + 1)[0] - at(n)[0], u(DIP_STANDARD.pitchMm));
    for (const n of [5, 6, 7]) close(at(n)[0] - at(n + 1)[0], u(DIP_STANDARD.pitchMm));
    close(at(1)[2] - at(8)[2], u(DIP_STANDARD.narrowRowSpacingMm));
    close(at(1)[0], at(8)[0]);
    close(at(4)[0], at(5)[0]);
    // Every lead lies within the package length and just outside its body width.
    for (const pin of chip.pins) {
      const [x, , z] = pinLocal(chip, chip.pins.indexOf(pin));
      expect(Math.abs(x)).toBeLessThan(chip.w / 2);
      expect(Math.abs(z)).toBeGreaterThan(u(6.35) / 2);
    }
    expect(chip.pins.map((pin) => [pin.physicalNumber, pin.name])).toEqual([
      [1, "GND"],
      [2, "TRIG"],
      [3, "OUT"],
      [4, "RESET"],
      [5, "CONT"],
      [6, "THRES"],
      [7, "DISCH"],
      [8, "VCC"],
    ]);
    expect(
      chip.pins.every((pin) => pin.connector === "solder" && pin.positionSource === "derived"),
    ).toBe(true);
  });

  it("keeps documented pin order and appends undocumented terminals as unverified pins", () => {
    const probe = norm(DS18B20_PROBE);
    expect(DS18B20_PROBE.pins).toHaveLength(0);
    expect(probe.pins.map((pin) => [pin.name, pin.kind, pin.unverified])).toEqual([
      ["Red lead", "passive", true],
      ["Black lead", "passive", true],
      ["Yellow lead", "passive", true],
    ]);
    expect(
      probe.pins.every((pin) => pin.physicalNumber === undefined && pin.functions === undefined),
    ).toBe(true);
    expect(generatedStatusText(probe)).toBe("Approximate geometry; pin functions unknown.");
    const hc = norm(HC_SR04);
    expect(hc.pins.map((pin) => [pin.name, pin.id, pin.connector])).toEqual([
      ["VCC", "t1-vcc", "header"],
      ["Trig", "t2-trig", "header"],
      ["Echo", "t3-echo", "header"],
      ["GND", "t4-gnd", "header"],
    ]);
    // Pins without numbered packages keep no invented physical numbers.
    expect(hc.pins.every((pin) => pin.physicalNumber === undefined)).toBe(true);
  });

  it("is idempotent and leaves built-in parts untouched", () => {
    const once = norm(HC_SR04);
    expect(norm(once)).toBe(once);
    const builtIn = { ...HC_SR04, id: "hc-sr04" };
    expect(normalizeGeneratedDefinition(builtIn)).toBe(builtIn);
  });

  it("rejects non-finite geometry and falls back to the approximate model", () => {
    const broken = structuredClone(HC_SR04) as PartDef & {
      engineering: { bodies: { positionMm: { x: number } }[] };
    };
    broken.engineering.bodies[0]!.positionMm.x = Number.NaN;
    expect(engineeringOf(broken)).toBeNull();
    const model = buildModel(broken);
    expect(model.userData["geometry"]).toBe("approximate");
    expect(norm(broken).geometry).toBe("approximate");
  });
});

describe("engineered 3D models", () => {
  it.each(ALL_ENGINEERED.map((def) => [def.name, def] as const))(
    "%s builds only finite geometry",
    (_name, def) => {
      const model = buildModel(def);
      expect(model.userData["geometry"]).toBe("engineered");
      let vertices = 0;
      model.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const position = object.geometry.getAttribute("position");
        for (let i = 0; i < position.array.length; i++)
          expect(Number.isFinite(position.array[i])).toBe(true);
        vertices += position.count * (object instanceof THREE.InstancedMesh ? object.count : 1);
        for (const value of object.matrixWorld.elements) expect(Number.isFinite(value)).toBe(true);
      });
      // Detailed but not excessively heavy.
      expect(vertices).toBeGreaterThan(100);
      expect(vertices).toBeLessThan(120000);
    },
  );

  it("puts every clickable pin on its drawn terminal (one authoritative position)", () => {
    for (const source of ALL_ENGINEERED) {
      const def = norm(source);
      const terminals = meshBoxes(buildModel(def)).filter(
        (entry) => entry.name.startsWith("terminal") || entry.name === "terminal-screws",
      );
      def.pins.forEach((_, index) => {
        const point = new THREE.Vector3(...pinLocal(def, index));
        const hit = terminals.some(({ box }) =>
          box.clone().expandByScalar(0.02).containsPoint(point),
        );
        expect({ part: def.name, pin: def.pins[index]!.name, hit }).toEqual({
          part: def.name,
          pin: def.pins[index]!.name,
          hit: true,
        });
      });
    }
  });

  it("matches the extracted board size, axis mapping and connector placement", () => {
    const model = buildModel(norm(HC_SR04));
    model.updateMatrixWorld(true);
    const board = model
      .getObjectByName("body:pcb")!
      .children.find((child) => (child as THREE.Mesh).geometry instanceof THREE.ExtrudeGeometry)!;
    const pcb = new THREE.Box3().setFromObject(board);
    const sizeOf = pcb.getSize(new THREE.Vector3());
    close(sizeOf.x, u(45), 1e-3); // width along X
    close(sizeOf.z, u(20), 1e-3); // depth along Z
    close(sizeOf.y, u(1.6), 1e-3); // thickness along Y (up)
    close(pcb.min.y, 0, 1e-6); // seated on the mounting plane
    const transducers = ["feature:sensor-element:tx", "feature:sensor-element:rx"].map(
      (name) => model.getObjectByName(name)!.position,
    );
    close(transducers[0]!.x, u(-13));
    close(transducers[1]!.x, u(13));
    expect(model.getObjectByName("sensor-mesh")).toBeDefined();
    // The four header pins leave the front edge at 2.54 mm pitch.
    const hc = norm(HC_SR04);
    const xs = hc.pins.map((_, i) => pinLocal(hc, i)[0]);
    xs.slice(1).forEach((x, i) => close(x - xs[i]!, u(2.54)));
    expect(hc.pins.every((_, i) => pinLocal(hc, i)[2] > hc.d / 2)).toBe(true);
  });

  it("cuts mounting holes where the contract places them", () => {
    const nano = buildModel(norm(ARDUINO_NANO));
    const pcb = nano.getObjectByName("body:pcb")!;
    const extrude = pcb.children.find(
      (child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.ExtrudeGeometry,
    ) as THREE.Mesh<THREE.ExtrudeGeometry>;
    const shape = extrude.geometry.parameters.shapes as THREE.Shape;
    expect(shape.holes).toHaveLength(4);
    const centres = shape.holes.map((hole) => {
      const arc = hole.curves[0] as THREE.EllipseCurve;
      // Shape Y is −Z in the scene.
      return [Math.round(arc.aX * 1000) / 1000, Math.round(-arc.aY * 1000) / 1000];
    });
    const r = (mm: number) => Math.round(u(mm) * 1000) / 1000;
    expect(centres).toEqual(
      expect.arrayContaining([
        [r(-20.95), r(-7.45)],
        [r(20.95), r(7.45)],
        [r(-20.95), r(7.45)],
        [r(20.95), r(-7.45)],
      ]),
    );
  });

  it("renders a development board with its own sub-components and two 15-pin rows", () => {
    const def = norm(ARDUINO_NANO);
    const model = buildModel(def);
    for (const name of [
      "feature:usb-connector:usb",
      "feature:ic:mcu",
      "feature:button:reset",
      "feature:crystal:resonator",
      "feature:male-header:spacer-front",
    ])
      expect(model.getObjectByName(name)).toBeDefined();
    // USB at the −X edge, overhanging the board like the real connector.
    expect(model.getObjectByName("feature:usb-connector:usb")!.position.x).toBeLessThan(
      -def.w / 2 + u(8),
    );
    const rows = new Map<number, number[]>();
    def.pins.forEach((_, i) => {
      const [x, , z] = pinLocal(def, i);
      rows.set(Math.round(z * 1000), [...(rows.get(Math.round(z * 1000)) ?? []), x]);
    });
    expect([...rows.keys()].sort((a, b) => a - b)).toEqual([
      -Math.round(u(7.62) * 1000),
      Math.round(u(7.62) * 1000),
    ]);
    for (const xs of rows.values()) {
      expect(xs).toHaveLength(15);
      xs.slice(1).forEach((x, i) => close(x - xs[i]!, u(2.54)));
    }
    // Header pins reach down to the seating plane (breadboard insertion).
    const posts = model.getObjectByName("terminal:header-posts") as THREE.InstancedMesh;
    const bounds = new THREE.Box3();
    meshBoxes(posts).forEach(({ box }) => bounds.union(box));
    close(bounds.min.y, 0, 1e-6);
  });

  it("builds non-PCB constructions from their own geometry", () => {
    const servo = buildModel(norm(SG90));
    expect(servo.getObjectByName("motor-shaft")).toBeDefined();
    const tabs = servo.getObjectByName("body:tabs")!;
    const tabShape = (tabs.children[0] as THREE.Mesh<THREE.ExtrudeGeometry>).geometry.parameters
      .shapes as THREE.Shape;
    expect(tabShape.holes).toHaveLength(2);
    const gear = servo.getObjectByName("body:gear-top")!.children[0] as THREE.Mesh;
    expect(gear.geometry).toBeInstanceOf(THREE.CylinderGeometry);
    const block = buildModel(norm(SCREW_TERMINAL));
    expect((block.getObjectByName("terminal-screws") as THREE.InstancedMesh).count).toBe(2);
    const probe = buildModel(norm(DS18B20_PROBE));
    const tube = probe.getObjectByName("body:tube")!.children[0] as THREE.Mesh;
    // The probe lies along X: a cylinder rotated onto the X axis.
    close(tube.rotation.z, Math.PI / 2);
  });

  it("keeps the approximate fallback for definitions without the contract", () => {
    const pump = norm(LEGACY_PUMP);
    expect(pump.geometry).toBe("approximate");
    expect(pump.pins.every((pin) => pin.positionSource === "approximate")).toBe(true);
    expect(buildModel(pump).userData["geometry"]).toBe("approximate");
    // Pins without stored positions sit on the body (top surface, front edge), not around it.
    pump.pins.forEach((_, index) => {
      const [x, y, z] = pinLocal(pump, index);
      expect(Math.abs(x)).toBeLessThanOrEqual(pump.w / 2);
      expect(Math.abs(z)).toBeLessThanOrEqual(pump.d / 2);
      close(y, pump.h);
    });
    expect(generatedStatusText(pump)).toMatch(/^Approximate visual model/);
  });
});
