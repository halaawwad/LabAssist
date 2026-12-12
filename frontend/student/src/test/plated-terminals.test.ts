import * as THREE from "three";
import { buildEngineeredModel } from "@/lib/lab/engineeredModel";
import { ARDUINO_NANO } from "./fixtures/generatedComponents";
import type { Engineering, Terminal } from "../../../../shared/lab/generatedComponent";

it("keeps a plated through-hole open while retaining ordinary surface pads", () => {
  const engineering = structuredClone(ARDUINO_NANO.engineering) as Engineering;
  engineering.bodies = [
    {
      ...engineering.bodies[0]!,
      role: "pcb",
      shape: "box",
      positionMm: { x: 0, y: 0.8, z: 0 },
      rotationDeg: { x: 0, y: 0, z: 0 },
      sizeMm: { width: 20, height: 1.6, depth: 10 },
      cutouts: [
        {
          kind: "hole",
          shape: "cylinder",
          positionMm: { x: 2, y: 0, z: 1 },
          sizeMm: { width: 1.1, height: 1.6, depth: 1.1 },
        },
      ],
    },
  ];
  engineering.features = [];
  engineering.markings = [];
  const terminal: Terminal = {
    ...engineering.terminals[0]!,
    id: "through",
    terminalType: "pad",
    featureId: null,
    geometryEvidence: { status: "APPROXIMATE", sourceIndex: null },
    positionMm: { x: 2, y: 1.6, z: 1 },
  };
  engineering.terminals = [
    terminal,
    { ...terminal, id: "surface", positionMm: { x: -2, y: 1.6, z: 1 } },
  ];
  const model = buildEngineeredModel(engineering);
  const ring = model.getObjectByName("terminal:through") as THREE.Mesh;
  expect(ring.geometry).toBeInstanceOf(THREE.RingGeometry);
  expect((ring.geometry as THREE.RingGeometry).parameters.innerRadius).toBeCloseTo(1.1 / 40);
  expect((model.getObjectByName("terminal:pads") as THREE.InstancedMesh).count).toBe(1);
});
