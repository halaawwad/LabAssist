/**
 * Browser harness for the real Hardware Lab renderer (LabEngine + models), used by
 * generated-lab.browser.cjs. It registers deterministic generated-component fixtures and
 * applies the same wire-acceptance rule as HardwareLab (checkWireFit before adding).
 * Test-only: it is bundled on demand and never part of the application build.
 */
import * as THREE from "three";
import { LabEngine } from "../../src/lib/lab/engine";
import { CATALOG_MAP } from "../../src/lib/lab/catalog";
import { checkWireFit } from "../../src/lib/lab/wireCompatibility";
import { validate } from "../../src/lib/lab/validate";
import type { CircuitData, PinRef, WireType } from "../../src/lib/lab/types";
import { normalizeGeneratedDefinition } from "../../../../shared/lab/generatedComponent";
import * as fixtures from "../../src/test/fixtures/generatedComponents";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useProject } from "../../src/lib/lab/useProject";
import { base64ToBytes, registerComponentAsset } from "../../../../shared/lab/componentAsset";
import { hybridDefinition } from "../../src/test/fixtures/hybridComponents";
import { localControllerFixture, localSensorFixture } from "./template-fixtures";

for (const def of [...fixtures.ALL_ENGINEERED, fixtures.LEGACY_PUMP])
  CATALOG_MAP[def.id] = normalizeGeneratedDefinition(def);

const host = document.getElementById("lab")!;
const projectHost = document.createElement("div");
projectHost.hidden = true;
document.body.appendChild(projectHost);
let project: ReturnType<typeof useProject>;
function ProjectHarness() {
  project = useProject();
  return null;
}
let projectRoot = createRoot(projectHost);
flushSync(() => projectRoot.render(createElement(ProjectHarness)));
let data: CircuitData = { parts: [], wires: [] };
let wireType: WireType = "jumper-mf";
let colour = "#e5484d";
const notices: unknown[] = [];
const engine = new LabEngine(host, {
  onSelect: () => {},
  onMovePart: () => {},
  onPinInfo: () => {},
  onDropPart: () => {},
  onWireCtrl: () => {},
  onConnect: (from: PinRef, to: PinRef) => {
    const fit = checkWireFit(data, from, to, wireType);
    notices.push(fit);
    if (!fit.ok) return;
    data = {
      ...data,
      wires: [
        ...data.wires,
        { id: `w${data.wires.length + 1}`, from, to, color: colour, type: wireType },
      ],
    };
    engine.setData(data, null, new Set());
  },
});
const internals = engine as unknown as {
  parts: Map<string, { group: THREE.Group; pins: THREE.Mesh[] }>;
  wireMeshes: Map<string, THREE.Mesh<THREE.TubeGeometry>>;
  target: THREE.Vector3;
  camera: THREE.OrthographicCamera;
  updateCamera(): void;
  dirty: boolean;
};

/** World boxes of all terminal meshes of a part (instanced meshes expanded). */
function terminalBoxes(partId: string) {
  const group = internals.parts.get(partId)!.group;
  group.updateMatrixWorld(true);
  const boxes: THREE.Box3[] = [];
  group.traverse((object) => {
    if (
      !(object instanceof THREE.Mesh) ||
      !(object.name.startsWith("terminal") || object.name === "terminal-screws")
    )
      return;
    object.geometry.computeBoundingBox();
    if (object instanceof THREE.InstancedMesh) {
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, matrix);
        boxes.push(
          object.geometry.boundingBox!.clone().applyMatrix4(matrix.premultiply(object.matrixWorld)),
        );
      }
    } else boxes.push(object.geometry.boundingBox!.clone().applyMatrix4(object.matrixWorld));
  });
  return boxes;
}

const api = {
  cameraZoom: () => internals.camera.zoom,
  saveAndRestore(scene: CircuitData) {
    flushSync(() => project.edit(() => scene));
    flushSync(() => project.save());
    flushSync(() => projectRoot.unmount());
    projectRoot = createRoot(projectHost);
    flushSync(() => projectRoot.render(createElement(ProjectHarness)));
    return project.active.data;
  },
  register(def: Parameters<typeof normalizeGeneratedDefinition>[0]) {
    CATALOG_MAP[def.id] = normalizeGeneratedDefinition(def) as (typeof CATALOG_MAP)[string];
  },
  /** Verifies and registers ready-made model bytes, as the lab route does after fetching them. */
  registerAsset: (sha256: string, base64: string) =>
    registerComponentAsset(sha256, base64ToBytes(base64)),
  /** Registers the LM393P hybrid fixture built from a manifest entry; returns its id. */
  registerHybrid(entry: unknown, id: string, documented: boolean) {
    const def = hybridDefinition(entry, id, documented);
    CATALOG_MAP[def.id] = normalizeGeneratedDefinition(def) as (typeof CATALOG_MAP)[string];
    return def.id;
  },
  /** Geometry kind drawn for a placed part ("imported", "engineered", "approximate"). */
  geometryOf: (partId: string) => {
    let kind: unknown = null;
    internals.parts.get(partId)?.group.traverse((object) => {
      if (kind === null && object.userData["geometry"]) kind = object.userData["geometry"];
    });
    return kind;
  },
  ids: Object.fromEntries(
    Object.entries(fixtures)
      .filter(([, v]) => (v as { id?: string })?.id)
      .map(([k, v]) => [k, (v as { id: string }).id]),
  ),
  pinIndex: (type: string, name: string) =>
    CATALOG_MAP[type]!.pins.findIndex((pin) => pin.name === name),
  setScene(next: CircuitData) {
    data = structuredClone(next);
    engine.setData(data, null, new Set());
  },
  getData: () => structuredClone(data),
  setWire(type: WireType, wireColour: string) {
    wireType = type;
    colour = wireColour;
  },
  notices: () => notices.splice(0),
  screenPoint: (ref: PinRef) => engine.connectionScreenPoint(ref),
  /** For each wire: both endpoints, the pin target positions and whether they sit on a drawn terminal. */
  inspectWires() {
    return data.wires.map((wire) => {
      const mesh = internals.wireMeshes.get(wire.id)!;
      const path = mesh.geometry.parameters.path;
      const ends = [path.getPoint(0), path.getPoint(1)];
      const result = [wire.from, wire.to].map((ref, i) => {
        const target = internals.parts
          .get(ref.partId)!
          .pins[ref.pin]!.getWorldPosition(new THREE.Vector3());
        const generated = data.parts
          .find((part) => part.id === ref.partId)!
          .type.startsWith("generated-");
        return {
          gap: ends[i]!.distanceTo(target),
          onTerminal: generated
            ? terminalBoxes(ref.partId).some((box) =>
                box.clone().expandByScalar(0.02).containsPoint(target),
              )
            : null,
        };
      });
      return {
        id: wire.id,
        colour: (mesh.material as THREE.MeshStandardMaterial).color.getHexString(),
        ends: result,
      };
    });
  },
  validate: () => validate(data),
  /** Frames the camera on a world point at a given zoom for close-up screenshots. */
  frame(x: number, z: number, zoom: number) {
    internals.target.set(x, 0, z);
    internals.camera.zoom = zoom;
    internals.updateCamera();
  },
  registerTemplateFixtures() {
    for (const def of [localSensorFixture(), localControllerFixture()])
      CATALOG_MAP[def.id] = normalizeGeneratedDefinition(def);
  },
  fixtureView(view: "top" | "side" | "perspective") {
    const p = view === "top" ? [0, 8, 0.001] : view === "side" ? [0, 1.3, 8] : [4, 5, 6];
    internals.camera.position.set(p[0]!, p[1]!, p[2]!);
    internals.camera.lookAt(0, 0, 0);
    internals.camera.updateProjectionMatrix();
    internals.dirty = true;
  },
};
(window as unknown as { lab: typeof api }).lab = api;
(window as unknown as { labReady: boolean }).labReady = true;
