/** Private headless entry: uses the same model factory as the interactive lab. */
import * as THREE from "three";
import { buildModel, normalizeGeneratedDefinition } from "./models";
import { CATALOG_MAP, type PartDef } from "./catalog";
import {
  assetOf,
  base64ToBytes,
  registerComponentAsset,
} from "../../../../../shared/lab/componentAsset";
import { LabEngine } from "./engine";
import { checkWireFit } from "./wireCompatibility";
import type { CircuitData, WireType } from "./types";

type View = "top" | "bottom" | "front" | "rear" | "left" | "right" | "perspective";
const directions: Record<View, [number, number, number]> = {
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  front: [0, 0, 1],
  rear: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  perspective: [1, 0.9, 1.2],
};

async function renderCandidate(input: {
  definition: PartDef;
  assetBase64?: string;
  reference?: boolean;
}): Promise<Record<string, string>> {
  const { definition, assetBase64 } = input;
  const normalized = normalizeGeneratedDefinition(definition);
  const asset = assetOf(normalized.engineering);
  if (
    asset &&
    (!assetBase64 || !(await registerComponentAsset(asset.sha256, base64ToBytes(assetBase64))))
  )
    throw new Error("Imported asset is missing or failed checksum/geometry validation");
  const model = buildModel(normalized);
  if (model.userData["modelUnavailable"])
    throw new Error(String(model.userData["generationError"] || "Model unavailable"));
  if (!input.reference && model.userData["geometry"] !== (asset ? "imported" : "engineered"))
    throw new Error("Candidate was not constructed by the expected model factory");
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) throw new Error("Candidate has no renderable geometry");
  const center = bounds.getCenter(new THREE.Vector3());
  const radius = bounds.getSize(new THREE.Vector3()).length() / 2;
  if (!Number.isFinite(radius) || radius <= 0) throw new Error("Invalid model bounds");
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#f1f3f5");
  scene.add(model);
  scene.add(new THREE.HemisphereLight("#ffffff", "#8c98a0", 2));
  const light = new THREE.DirectionalLight("#ffffff", 2.2);
  light.position.set(4, 8, 6);
  scene.add(light);
  const fill = new THREE.DirectionalLight("#ffffff", 0.8);
  fill.position.set(-4, 3, -5);
  scene.add(fill);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(1024, 1024);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);
  const images: Record<string, string> = {};
  try {
    for (const view of Object.keys(directions) as View[]) {
      const camera = new THREE.OrthographicCamera(
        -radius * 1.18,
        radius * 1.18,
        radius * 1.18,
        -radius * 1.18,
        0.001,
        radius * 10 + 10,
      );
      const direction = new THREE.Vector3(...directions[view]).normalize();
      camera.position.copy(center).addScaledVector(direction, radius * 3 + 1);
      if (view === "top") camera.up.set(0, 0, -1);
      if (view === "bottom") camera.up.set(0, 0, 1);
      camera.lookAt(center);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      images[view] = renderer.domElement.toDataURL("image/png").split(",")[1]!;
    }
    // Close-ups use real feature bounds, so each image shows the same assembled model.
    const targets: THREE.Object3D[] = [];
    model.traverse((object) => {
      if (
        /^feature:(ic|sensor-element|female-header|male-header|screw-terminal|jst-connector|usb-connector|socket):/.test(
          object.name,
        )
      )
        targets.push(object);
    });
    for (const [index, target] of targets.slice(0, 3).entries()) {
      const box = new THREE.Box3().setFromObject(target),
        size = box.getSize(new THREE.Vector3());
      const focus = box.getCenter(new THREE.Vector3()),
        extent = Math.max(size.length() * 0.75, radius * 0.08);
      if (box.isEmpty() || !Number.isFinite(extent)) continue;
      const camera = new THREE.OrthographicCamera(
        -extent,
        extent,
        extent,
        -extent,
        0.001,
        radius * 10 + 10,
      );
      camera.position
        .copy(focus)
        .add(new THREE.Vector3(1, 1, 1).normalize().multiplyScalar(radius * 3 + 1));
      camera.lookAt(focus);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      images[`closeup-${index + 1}`] = renderer.domElement.toDataURL("image/png").split(",")[1]!;
    }
    return images;
  } finally {
    renderer.dispose();
    renderer.domElement.remove();
  }
}
(window as unknown as { renderCandidate: typeof renderCandidate }).renderCandidate =
  renderCandidate;
/** Local visual benchmark uses the same camera and lights for curated models. */
async function renderReference(input: { id: string }) {
  const definition = CATALOG_MAP[input.id];
  if (!definition) throw new Error(`Unknown reference ${input.id}`);
  return renderCandidate({ definition, reference: true });
}
(window as unknown as { renderReference: typeof renderReference }).renderReference =
  renderReference;

/** Exercise this exact definition in the production lab engine, not a surrogate mesh. */
async function validateLabCandidate(input: { definition: PartDef; assetBase64?: string }) {
  const def = normalizeGeneratedDefinition(input.definition);
  const asset = assetOf(def.engineering);
  if (
    asset &&
    (!input.assetBase64 ||
      !(await registerComponentAsset(asset.sha256, base64ToBytes(input.assetBase64))))
  )
    throw new Error("Imported asset unavailable");
  if (!def.id.startsWith("generated-")) throw new Error("Invalid generated candidate ID");
  const engineering = def.engineering as {
    terminals?: {
      id: string;
      featureId?: string | null;
      terminalType: string;
      geometryEvidence: { status: string };
    }[];
  };
  const terminals = engineering.terminals ?? [];
  if (!terminals.length) throw new Error("No physical terminal definitions");
  const host = document.createElement("div");
  host.style.cssText = "width:1000px;height:800px;--background:#ffffff";
  document.body.appendChild(host);
  const previous = CATALOG_MAP[def.id];
  CATALOG_MAP[def.id] = def;
  const engine = new LabEngine(host, {
    onSelect: () => {},
    onMovePart: () => {},
    onPinInfo: () => {},
    onDropPart: () => {},
    onWireCtrl: () => {},
    onConnect: () => {},
  });
  const state = engine as unknown as {
    parts: Map<string, { group: THREE.Group; pins: THREE.Mesh[] }>;
    wireMeshes: Map<string, THREE.Mesh<THREE.TubeGeometry>>;
  };
  try {
    for (const terminal of terminals) {
      if (terminal.geometryEvidence.status === "UNKNOWN")
        throw new Error(`Terminal geometry unknown: ${terminal.id}`);
      const index = def.pins.findIndex((pin) => pin.id === terminal.id);
      if (index < 0 || def.pins.filter((pin) => pin.id === terminal.id).length !== 1)
        throw new Error(`Terminal ID not mapped uniquely: ${terminal.id}`);
      const from = { partId: "candidate", pin: index, pinId: terminal.id };
      const options = ["arduino-uno", "resistor-220"];
      let selected: { type: string; wireType: WireType } | undefined;
      for (const type of options)
        for (const wireType of [
          "jumper-mm",
          "jumper-mf",
          "jumper-fm",
          "jumper-ff",
          "power",
        ] as WireType[]) {
          const scene: CircuitData = {
            parts: [
              { id: "candidate", type: def.id, x: 0, z: 0, rot: 0 },
              { id: "existing", type, x: 3, z: 0, rot: 0 },
            ],
            wires: [],
          };
          if (checkWireFit(scene, from, { partId: "existing", pin: 0 }, wireType).ok) {
            selected = { type, wireType };
            break;
          }
        }
      if (!selected)
        throw new Error(`Terminal cannot accept a supported physical wire: ${terminal.id}`);
      const scene: CircuitData = {
        parts: [
          { id: "candidate", type: def.id, x: 0, z: 0, rot: 0 },
          { id: "existing", type: selected.type, x: 3, z: 0, rot: 0 },
        ],
        wires: [
          {
            id: "wire",
            from,
            to: { partId: "existing", pin: 0 },
            color: "#ff0000",
            type: selected.wireType,
          },
        ],
      };
      for (const rotation of [0, 1, 2, 3]) {
        scene.parts[0]!.rot = rotation;
        scene.parts[0]!.x = rotation * 0.3;
        scene.parts[0]!.z = rotation * 0.2;
        const restored = JSON.parse(JSON.stringify(scene)) as CircuitData;
        if (restored.wires[0]?.from.pinId !== terminal.id)
          throw new Error("Terminal ID did not survive serialization");
        engine.setData(restored, null, new Set());
        const placed = state.parts.get("candidate"),
          wire = state.wireMeshes.get("wire");
        if (!placed || !wire || !placed.pins[index])
          throw new Error(`Lab failed to load terminal ${terminal.id}`);
        const point = placed.pins[index]!.getWorldPosition(new THREE.Vector3()),
          end = wire.geometry.parameters.path.getPoint(0);
        if (point.distanceTo(end) > 1e-4)
          throw new Error(`Wire is misaligned at terminal ${terminal.id}`);
        const boxes: THREE.Box3[] = [];
        placed.group.updateMatrixWorld(true);
        placed.group.traverse((object) => {
          if (!(object instanceof THREE.Mesh) || !object.name.startsWith("terminal")) return;
          object.geometry.computeBoundingBox();
          if (!object.geometry.boundingBox) return;
          if (object instanceof THREE.InstancedMesh) {
            for (let i = 0; i < object.count; i++) {
              const matrix = new THREE.Matrix4();
              object.getMatrixAt(i, matrix);
              boxes.push(
                object.geometry
                  .boundingBox!.clone()
                  .applyMatrix4(matrix.premultiply(object.matrixWorld)),
              );
            }
          } else boxes.push(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
        });
        // An explicit pin or wire-lead may itself be the visible conductor, rather
        // than a separately named terminal mesh in buildEngineeredModel.
        if (
          terminal.featureId &&
          (terminal.featureId.startsWith("pin-geometry-") || terminal.terminalType === "wire-lead")
        ) {
          const featureId = terminal.featureId;
          placed.group.traverse((object) => {
            if (object.name.endsWith(`:${featureId}`))
              boxes.push(new THREE.Box3().setFromObject(object));
          });
        }
        if (!boxes.some((box) => box.expandByScalar(0.02).containsPoint(point)))
          throw new Error(`No physical contact at terminal ${terminal.id}`);
      }
    }
    return { terminalCount: terminals.length, rotations: 4, serialized: true };
  } finally {
    engine.dispose();
    host.remove();
    if (previous) CATALOG_MAP[def.id] = previous;
    else delete CATALOG_MAP[def.id];
  }
}
(window as unknown as { validateLabCandidate: typeof validateLabCandidate }).validateLabCandidate =
  validateLabCandidate;
