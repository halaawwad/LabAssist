/**
 * Renders a generated component from its validated engineering contract
 * (`labassist.component-geometry/1`, see shared/lab/generatedComponent.ts).
 *
 * Every field the renderer can use is consumed: bodies (box, rounded box, cylinder,
 * extrusion, with holes and recesses), features by kind (ICs, headers, connectors,
 * passives, displays, sensor elements, mechanical parts), printed markings and
 * terminals. Terminals are drawn at exactly the positions that pinLocal() returns for
 * the clickable pin targets, so the visible contact and the wire attachment point come
 * from one definition.
 *
 * Units: the contract is in millimetres; the scene uses MM_PER_SCENE_UNIT (20 mm) per
 * unit with the same axes and origin (footprint centre on the ground, +Y up, +Z front).
 * Materials and repeated geometries are shared within one model; repeated header and
 * socket contacts use instanced meshes.
 */
import * as THREE from "three";
import type { ComponentAssetRef, ParsedAsset } from "../../../../../shared/lab/componentAsset";
import {
  EXIT_VECTOR,
  MM_PER_SCENE_UNIT,
  type BodyPart,
  type Engineering,
  type Feature,
  type MaterialSpec,
  type Marking,
  type Terminal,
  type Vec3,
} from "../../../../../shared/lab/generatedComponent";

const S = (mm: number) => mm / MM_PER_SCENE_UNIT;
const sv = (v: Vec3) => new THREE.Vector3(S(v.x), S(v.y), S(v.z));
const DEG = Math.PI / 180;

/** Per-model resource cache: one material per appearance, one geometry per shape. */
class Kit {
  readonly group = new THREE.Group();
  private materials = new Map<string, THREE.Material>();
  private geometries = new Map<string, THREE.BufferGeometry>();
  material(
    spec: Pick<MaterialSpec, "color" | "metalness" | "roughness"> & {
      kind?: string;
      emissive?: string;
      opacity?: number;
    },
  ) {
    const key = JSON.stringify(spec);
    let material = this.materials.get(key);
    if (!material) {
      material =
        spec.kind === "glass"
          ? new THREE.MeshPhysicalMaterial({
              color: spec.color,
              roughness: Math.min(spec.roughness, 0.2),
              metalness: 0,
              transparent: true,
              opacity: spec.opacity ?? 0.75,
              emissive: spec.emissive ?? "#000000",
              emissiveIntensity: 0.25,
            })
          : new THREE.MeshStandardMaterial({
              color: spec.color,
              metalness: spec.metalness,
              roughness: spec.roughness,
              ...(spec.emissive ? { emissive: spec.emissive, emissiveIntensity: 0.35 } : {}),
            });
      this.materials.set(key, material);
    }
    return material;
  }
  metal(color = "#c9ccd0", roughness = 0.3) {
    return this.material({ color, metalness: 0.9, roughness });
  }
  gold() {
    return this.material({ color: "#d4b25a", metalness: 0.95, roughness: 0.25 });
  }
  plastic(color: string, roughness = 0.5) {
    return this.material({ color, metalness: 0.02, roughness });
  }
  geometry(key: string, make: () => THREE.BufferGeometry) {
    let geometry = this.geometries.get(key);
    if (!geometry) {
      geometry = make();
      this.geometries.set(key, geometry);
    }
    return geometry;
  }
  box(w: number, h: number, d: number) {
    return this.geometry(`box:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d));
  }
  cylinder(r: number, h: number, segments = 24) {
    return this.geometry(
      `cyl:${r}:${h}:${segments}`,
      () => new THREE.CylinderGeometry(r, r, h, segments),
    );
  }
  mesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    parent: THREE.Object3D = this.group,
    position?: THREE.Vector3 | [number, number, number],
    name?: string,
  ) {
    const mesh = new THREE.Mesh(geometry, material);
    if (Array.isArray(position)) mesh.position.set(...position);
    else if (position) mesh.position.copy(position);
    mesh.castShadow = mesh.receiveShadow = true;
    // Model meshes are never pick targets; the engine adds dedicated pin targets.
    mesh.raycast = () => {};
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }
  /** Instanced copies of one mesh at many positions (header pins, socket openings). */
  instances(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    positions: THREE.Vector3[],
    parent: THREE.Object3D = this.group,
    name?: string,
  ) {
    if (!positions.length) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, positions.length);
    const matrix = new THREE.Matrix4();
    positions.forEach((position, index) =>
      mesh.setMatrixAt(index, matrix.makeTranslation(position.x, position.y, position.z)),
    );
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.raycast = () => {};
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }
}

const darker = (color: string, factor = 0.45) =>
  `#${new THREE.Color(color).multiplyScalar(factor).getHexString()}`;

function roundedRect(w: number, d: number, r: number) {
  const shape = new THREE.Shape();
  const radius = Math.max(0, Math.min(r, w / 2 - 1e-4, d / 2 - 1e-4));
  // Shape Y is −Z in the scene after the −90° X rotation applied by the caller.
  shape.moveTo(-w / 2 + radius, -d / 2);
  shape.lineTo(w / 2 - radius, -d / 2);
  if (radius) shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + radius);
  shape.lineTo(w / 2, d / 2 - radius);
  if (radius) shape.quadraticCurveTo(w / 2, d / 2, w / 2 - radius, d / 2);
  shape.lineTo(-w / 2 + radius, d / 2);
  if (radius) shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - radius);
  shape.lineTo(-w / 2, -d / 2 + radius);
  if (radius) shape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + radius, -d / 2);
  return shape;
}

/** A vertical prism from a shape in the X/Z plane, bottom at y = 0, centred in X/Z. */
function prism(shape: THREE.Shape, height: number, bevel = 0) {
  const edge = Math.min(bevel, height / 4);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height - 2 * edge,
    bevelEnabled: edge > 0,
    bevelThickness: edge,
    bevelSize: edge,
    bevelOffset: -edge,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geometry.translate(0, 0, edge);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

/** Rotation of a body or feature, applied in X, Y, Z order as defined by the contract. */
const applyRotation = (object: THREE.Object3D, r: Vec3) =>
  object.rotation.set(r.x * DEG, r.y * DEG, r.z * DEG, "XYZ");

function buildBody(kit: Kit, body: BodyPart, dipPackage = false) {
  const holder = new THREE.Group();
  holder.name = `body:${body.id}`;
  holder.position.copy(sv(body.positionMm));
  applyRotation(holder, body.rotationDeg);
  kit.group.add(holder);
  const w = S(body.sizeMm.width),
    h = S(body.sizeMm.height),
    d = S(body.sizeMm.depth);
  const material = kit.material({
    ...body.material,
    roughness:
      body.material.kind === "pcb"
        ? Math.max(body.material.roughness, 0.6)
        : body.material.roughness,
  });
  // A front-to-back bore must remove material, not paint a dark disk on the face.
  // The existing X/Z prism handles vertical holes; an X/Y extrusion handles Z holes.
  const throughZ =
    body.shape !== "cylinder" && body.shape !== "extrusion"
      ? body.cutouts.filter(
          (cut) =>
            (cut.kind === "hole" || cut.kind === "opening") &&
            cut.shape === "cylinder" &&
            cut.sizeMm.depth >= body.sizeMm.depth * 0.98 &&
            Math.abs(cut.positionMm.x) + cut.sizeMm.width / 2 < body.sizeMm.width / 2 &&
            Math.abs(cut.positionMm.y) + cut.sizeMm.height / 2 < body.sizeMm.height / 2,
        )
      : [];
  if (throughZ.length) {
    const shape = roundedRect(w, h, body.shape === "rounded-box" ? S(body.cornerRadiusMm) : 0);
    for (const cut of throughZ) {
      const path = new THREE.Path();
      path.absarc(
        S(cut.positionMm.x),
        S(cut.positionMm.y),
        S(Math.min(cut.sizeMm.width, cut.sizeMm.height)) / 2,
        0,
        Math.PI * 2,
        true,
      );
      shape.holes.push(path);
    }
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: d,
      bevelEnabled: false,
      curveSegments: 32,
    });
    kit.mesh(geometry, material, holder, [0, 0, -d / 2], `body:${body.id}:through-z`);
    return;
  }
  // Vertical through-holes are cut into the body outline; other cut-outs become recesses.
  const throughHoles = body.cutouts.filter(
    (cut) =>
      (cut.kind === "hole" || cut.kind === "opening") &&
      cut.shape === "cylinder" &&
      cut.sizeMm.height >= body.sizeMm.height * 0.8,
  );
  const recesses = body.cutouts.filter((cut) => !throughHoles.includes(cut));
  if (body.shape === "cylinder") {
    const mesh = kit.mesh(new THREE.CylinderGeometry(w / 2, w / 2, h, 32), material, holder);
    if (body.axis === "x") mesh.rotation.z = Math.PI / 2;
    if (body.axis === "z") mesh.rotation.x = Math.PI / 2;
  } else {
    const shape =
      body.shape === "extrusion"
        ? new THREE.Shape(body.outlineMm.map((p) => new THREE.Vector2(S(p.x), -S(p.z))))
        : roundedRect(w, d, body.shape === "rounded-box" ? S(body.cornerRadiusMm) : 0);
    for (const hole of throughHoles) {
      const path = new THREE.Path();
      path.absarc(
        S(hole.positionMm.x),
        -S(hole.positionMm.z),
        S(Math.min(hole.sizeMm.width, hole.sizeMm.depth)) / 2,
        0,
        Math.PI * 2,
        true,
      );
      shape.holes.push(path);
    }
    const edge =
      (body.shape === "rounded-box" ||
        (body.shape === "box" && body.material.kind === "plastic")) &&
      !throughHoles.length &&
      body.material.kind !== "pcb"
        ? Math.min(w, d, h) * 0.035
        : 0;
    const notch =
      dipPackage && body.role === "main-body" && body.shape !== "extrusion" && !throughHoles.length;
    if (notch) {
      // A shallow moulded half-round recess on the pin-1 end; keep the lower
      // body intact so it is a cavity rather than a painted disk or a through cut.
      const radius = Math.min(d * 0.14, w * 0.12);
      const topDepth = Math.min(h * 0.15, S(0.35));
      const top = new THREE.Shape();
      top.moveTo(-w / 2, -d / 2);
      top.lineTo(w / 2, -d / 2);
      top.lineTo(w / 2, d / 2);
      top.lineTo(-w / 2, d / 2);
      top.lineTo(-w / 2, radius);
      top.quadraticCurveTo(-w / 2 + radius, radius, -w / 2 + radius, 0);
      top.quadraticCurveTo(-w / 2 + radius, -radius, -w / 2, -radius);
      top.lineTo(-w / 2, -d / 2);
      const lower = kit.mesh(prism(shape, h - topDepth, edge), material, holder);
      lower.position.y = -h / 2;
      const upper = kit.mesh(prism(top, topDepth, Math.min(edge, topDepth / 4)), material, holder);
      upper.position.y = h / 2 - topDepth;
    } else {
      const mesh = kit.mesh(prism(shape, h, edge), material, holder);
      mesh.position.y = -h / 2;
    }
    // Plated rings around mounting holes of circuit boards.
    if (body.material.kind === "pcb")
      for (const hole of throughHoles) {
        const radius = S(Math.min(hole.sizeMm.width, hole.sizeMm.depth)) / 2;
        const ring = kit.mesh(
          kit.geometry(`ring:${radius}`, () => new THREE.RingGeometry(radius, radius * 1.55, 24)),
          kit.gold(),
          holder,
          [S(hole.positionMm.x), h / 2 + 0.002, S(hole.positionMm.z)],
        );
        ring.rotation.x = -Math.PI / 2;
        // Inner plated barrel connects the two faces of a through-hole.
        const plating = new THREE.MeshStandardMaterial({
          color: "#c2a76b",
          metalness: 0.85,
          roughness: 0.3,
          side: THREE.DoubleSide,
        });
        const barrel = kit.mesh(
          new THREE.CylinderGeometry(radius, radius, h, 24, 1, true),
          plating,
          holder,
          [S(hole.positionMm.x), 0, S(hole.positionMm.z)],
          "pcb-hole-barrel",
        );
        barrel.castShadow = barrel.receiveShadow = true;
      }
  }
  const inner = kit.plastic(darker(body.material.color, 0.35), 0.9);
  for (const cut of recesses) {
    const size = new THREE.Vector3(
      S(cut.sizeMm.width),
      Math.min(S(cut.sizeMm.height), h),
      S(cut.sizeMm.depth),
    );
    const geometry =
      cut.shape === "cylinder"
        ? kit.cylinder(Math.min(size.x, size.z) / 2, size.y)
        : kit.box(size.x, size.y, size.z);
    // The dark insert sits flush with the surface it opens into, slightly proud to avoid z-fighting.
    kit.mesh(
      geometry,
      inner,
      holder,
      [S(cut.positionMm.x), S(cut.positionMm.y) + 0.002, S(cut.positionMm.z)],
      `cutout:${cut.kind}`,
    );
  }
}

/** Execute the generic body geometry builder for one explicitly selected body. */
export function buildPlannedBody(body: BodyPart): THREE.Group {
  const kit = new Kit();
  buildBody(kit, body);
  const holder = kit.group.children[0] as THREE.Group;
  kit.group.remove(holder);
  return holder;
}

/** The face of the component a connector opening looks out of: the nearest outer face. */
function outwardAxis(feature: Feature, extents: THREE.Vector3): THREE.Vector3 {
  const p = sv(feature.positionMm);
  const rx = Math.abs(p.x) / Math.max(extents.x, 1e-3),
    rz = Math.abs(p.z) / Math.max(extents.z, 1e-3);
  return rx >= rz
    ? new THREE.Vector3(Math.sign(p.x) || 1, 0, 0)
    : new THREE.Vector3(0, 0, Math.sign(p.z) || 1);
}

/** Woven protective mesh, as on ultrasonic transducers and gas sensors. */
function meshTexture() {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext?.("2d");
  if (!context) return null;
  canvas.width = canvas.height = 128;
  context.fillStyle = "#3a3e41";
  context.fillRect(0, 0, 128, 128);
  context.strokeStyle = "#7b8186";
  context.lineWidth = 1.2;
  for (let i = 0; i <= 128; i += 6) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 128);
    context.moveTo(0, i);
    context.lineTo(128, i);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function textTexture(text: string, color: string, background?: string) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext?.("2d");
  if (!context) return null;
  canvas.width = 512;
  canvas.height = 128;
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.fillStyle = color;
  context.font = "bold 72px Arial, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, 256, 68, 500);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Printed text on a surface; skipped where no 2D canvas exists (tests, some WebViews). */
function printed(
  kit: Kit,
  text: string,
  color: string,
  width: number,
  height: number,
  position: THREE.Vector3,
  face: Marking["surface"] = "top",
  parent: THREE.Object3D = kit.group,
) {
  const map = textTexture(text, color);
  if (!map) return;
  const plane = kit.mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
    parent,
    position,
    `marking:${text}`,
  );
  plane.castShadow = false;
  const rotations: Record<Marking["surface"], [number, number, number]> = {
    top: [-Math.PI / 2, 0, 0],
    bottom: [Math.PI / 2, 0, 0],
    front: [0, 0, 0],
    back: [0, Math.PI, 0],
    right: [0, Math.PI / 2, 0],
    left: [0, -Math.PI / 2, 0],
  };
  plane.rotation.set(...rotations[face]);
}

function featureFrame(kit: Kit, feature: Feature) {
  const frame = new THREE.Group();
  frame.name = `feature:${feature.kind}:${feature.id}`;
  frame.position.copy(sv(feature.positionMm));
  applyRotation(frame, feature.rotationDeg);
  kit.group.add(frame);
  return frame;
}

/** Contact positions of a feature in its own frame: linked terminals first, else its array. */
function contactPositions(feature: Feature, terminals: Terminal[]): THREE.Vector3[] {
  const linked = terminals.filter((terminal) => terminal.featureId === feature.id);
  const centre = sv(feature.positionMm);
  const inverse = new THREE.Quaternion()
    .setFromEuler(
      new THREE.Euler(
        feature.rotationDeg.x * DEG,
        feature.rotationDeg.y * DEG,
        feature.rotationDeg.z * DEG,
        "XYZ",
      ),
    )
    .invert();
  if (linked.length)
    return linked.map((terminal) => sv(terminal.positionMm).sub(centre).applyQuaternion(inverse));
  if (!feature.array) return [];
  const { rows, columns, pitchMm } = feature.array;
  const positions: THREE.Vector3[] = [];
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++)
      positions.push(
        new THREE.Vector3(
          S((column - (columns - 1) / 2) * pitchMm),
          S(feature.sizeMm.height) / 2,
          S((row - (rows - 1) / 2) * pitchMm),
        ),
      );
  return positions;
}

function buildFeature(
  kit: Kit,
  feature: Feature,
  terminals: Terminal[],
  extents: THREE.Vector3,
  dipPackage = false,
) {
  const frame = featureFrame(kit, feature);
  const w = S(feature.sizeMm.width),
    h = S(feature.sizeMm.height),
    d = S(feature.sizeMm.depth);
  const material = kit.material(feature.material);
  const body = (mat: THREE.Material = material, height = h, y = 0) =>
    feature.shape === "cylinder"
      ? kit.mesh(kit.cylinder(Math.min(w, d) / 2, height, 32), mat, frame, [0, y, 0])
      : feature.shape === "rounded-box"
        ? (() => {
            const mesh = kit.mesh(
              prism(
                roundedRect(w, d, Math.min(w, d) * 0.18),
                height,
                Math.min(w, d, height) * 0.035,
              ),
              mat,
              frame,
              [0, y - height / 2, 0],
            );
            return mesh;
          })()
        : kit.mesh(kit.box(w, height, d), mat, frame, [0, y, 0]);
  const top = h / 2;
  const contacts = contactPositions(feature, terminals);
  const label = (text: string | null, color = "#e9ece8") => {
    if (text)
      printed(
        kit,
        text,
        color,
        Math.min(w * 0.9, Math.max(w, d) * 0.9),
        Math.min(d * 0.45, h * 3, 0.2),
        new THREE.Vector3(0, top + 0.003, 0),
        "top",
        frame,
      );
  };
  switch (feature.kind) {
    case "ic": {
      // A very thin IC feature marks the top surface of a package body (dimple, notch, text).
      const surfaceOnly = feature.sizeMm.height < 0.3;
      if (!surfaceOnly) body();
      const mark = kit.plastic(darker(feature.material.color, 0.55), 0.8);
      kit.mesh(
        kit.cylinder(Math.min(w, d) * 0.07, 0.003, 16),
        mark,
        frame,
        [-w / 2 + Math.min(w, d) * 0.16, top + 0.0015, d / 2 - Math.min(w, d) * 0.16],
        "ic-pin1-dimple",
      );
      // Moulded semicircular notch on the pin-1 end (−X), opening into the body.
      if (!dipPackage)
        kit.mesh(
          kit.geometry(
            `notch:${Math.min(w, d)}`,
            () =>
              new THREE.CylinderGeometry(
                Math.min(w, d) * 0.13,
                Math.min(w, d) * 0.13,
                0.003,
                20,
                1,
                false,
                0,
                Math.PI,
              ),
          ),
          mark,
          frame,
          [-w / 2, top + 0.0015, 0],
          "ic-notch",
        );
      label(feature.label);
      // Cosmetic leads only when no terminals carry the real leads.
      if (!terminals.some((terminal) => terminal.featureId === feature.id) && feature.array) {
        const lead = kit.box(S(0.45), S(0.25), S(1.2));
        const positions = contacts.map(
          (p) => new THREE.Vector3(p.x, -top + S(0.4), (p.z >= 0 ? 1 : -1) * (d / 2 + S(0.5))),
        );
        kit.instances(lead, kit.metal(), positions, frame, "ic-leads");
      }
      break;
    }
    case "male-header": {
      body(kit.plastic("#1b1d1f", 0.6));
      // Posts are drawn by header-pin terminals; draw cosmetic posts only for unlinked arrays.
      if (!terminals.some((terminal) => terminal.featureId === feature.id))
        kit.instances(
          kit.box(S(0.64), S(6), S(0.64)),
          kit.gold(),
          contacts.map((p) => new THREE.Vector3(p.x, top + S(2), p.z)),
          frame,
          "header-posts",
        );
      break;
    }
    case "female-header":
    case "socket": {
      body(kit.plastic("#1b1d1f", 0.6));
      // One square opening per contact, as on the reference Arduino sockets.
      kit.instances(
        kit.box(S(1), S(0.4), S(1)),
        kit.plastic("#050607", 0.95),
        contacts.map((p) => new THREE.Vector3(p.x, top - S(0.15), p.z)),
        frame,
        "socket-openings",
      );
      // Linked contacts are drawn by their header-socket terminals.
      if (!terminals.some((terminal) => terminal.featureId === feature.id))
        kit.instances(
          kit.box(S(0.5), S(0.2), S(0.5)),
          kit.gold(),
          contacts.map((p) => new THREE.Vector3(p.x, top - S(0.3), p.z)),
          frame,
          "socket-contacts",
        );
      break;
    }
    case "screw-terminal": {
      const linked = terminals.some((terminal) => terminal.featureId === feature.id);
      const openings = contacts.length ? contacts : [new THREE.Vector3(0, top, 0)];
      // Extrude the front profile with openings cut through it. A dark back wall
      // set behind the front face makes each wire entry a real recess.
      const profile = new THREE.Shape();
      profile.moveTo(-w / 2, -h / 2);
      profile.lineTo(w / 2, -h / 2);
      profile.lineTo(w / 2, h / 2);
      profile.lineTo(-w / 2, h / 2);
      profile.closePath();
      const openingWidth = Math.min(S(2.2), w / Math.max(openings.length * 1.4, 1.4));
      const openingHeight = Math.min(S(2), h * 0.6);
      for (const p of openings) {
        if (Math.abs(p.x) + openingWidth / 2 >= w / 2) continue;
        const hole = new THREE.Path();
        hole.moveTo(p.x - openingWidth / 2, -openingHeight / 2);
        hole.lineTo(p.x - openingWidth / 2, openingHeight / 2);
        hole.lineTo(p.x + openingWidth / 2, openingHeight / 2);
        hole.lineTo(p.x + openingWidth / 2, -openingHeight / 2);
        hole.closePath();
        profile.holes.push(hole);
      }
      const shell = kit.mesh(
        new THREE.ExtrudeGeometry(profile, { depth: d, bevelEnabled: false }),
        material,
        frame,
      );
      shell.position.z = -d / 2;
      kit.mesh(
        kit.box(w * 0.98, h * 0.95, Math.min(d * 0.1, S(0.2))),
        kit.plastic("#08090a", 0.95),
        frame,
        [0, 0, d * 0.2],
        "wire-entry-back",
      );
      // Linked screws sit exactly at their terminal's attachment height.
      const screwY = (p: THREE.Vector3) => (linked ? p.y - S(0.2) : top + S(0.2));
      kit.instances(
        kit.cylinder(S(1.3), S(0.4), 20),
        kit.metal("#b9bdc1"),
        openings.map((p) => new THREE.Vector3(p.x, screwY(p), p.z)),
        frame,
        "terminal-screws",
      );
      kit.instances(
        kit.box(S(2), S(0.12), S(0.35)),
        kit.plastic("#2a2d30"),
        openings.map((p) => new THREE.Vector3(p.x, screwY(p) + S(0.22), p.z)),
        frame,
        "screw-slots",
      );
      break;
    }
    case "usb-connector":
    case "barrel-jack":
    case "jst-connector": {
      const out = outwardAxis(feature, extents);
      const local = out.clone().applyQuaternion(frame.quaternion.clone().invert());
      if (feature.kind === "usb-connector") {
        const alongX = Math.abs(local.x) > 0.5;
        const width = alongX ? d : w;
        const length = alongX ? w : d;
        const profile = new THREE.Shape();
        profile.moveTo(-width / 2, -h / 2);
        profile.lineTo(width / 2, -h / 2);
        profile.lineTo(width / 2, h / 2);
        profile.lineTo(-width / 2, h / 2);
        profile.closePath();
        const cavity = new THREE.Path();
        cavity.moveTo(-width * 0.39, -h * 0.275);
        cavity.lineTo(-width * 0.39, h * 0.275);
        cavity.lineTo(width * 0.39, h * 0.275);
        cavity.lineTo(width * 0.39, -h * 0.275);
        cavity.closePath();
        profile.holes.push(cavity);
        const shell = kit.mesh(
          new THREE.ExtrudeGeometry(profile, { depth: length, bevelEnabled: false }),
          kit.metal("#b8bec4", 0.25),
          frame,
        );
        shell.position.z = -length / 2;
        if (alongX) {
          shell.rotation.y = Math.PI / 2;
          shell.position.set(-length / 2, 0, 0);
        }
      } else body(material);
      const opening = local.clone().multiplyScalar(0.5);
      const hole =
        feature.kind === "barrel-jack"
          ? kit.mesh(
              kit.cylinder(Math.min(h, Math.abs(local.x) > 0.5 ? d : w) * 0.3, 0.02, 24),
              kit.plastic("#050505", 0.95),
              frame,
            )
          : kit.mesh(
              kit.box(
                Math.abs(local.x) > 0.5 ? 0.02 : w * 0.78,
                h * 0.55,
                Math.abs(local.x) > 0.5 ? d * 0.78 : 0.02,
              ),
              kit.plastic("#0a0b0c", 0.95),
              frame,
            );
      const recess = feature.kind === "usb-connector" ? 0.65 : 1;
      hole.position.set(opening.x * w * recess, 0, opening.z * d * recess);
      if (feature.kind === "barrel-jack") {
        hole.rotation.set(
          Math.abs(local.z) > 0.5 ? Math.PI / 2 : 0,
          0,
          Math.abs(local.x) > 0.5 ? Math.PI / 2 : 0,
        );
        kit
          .mesh(kit.cylinder(S(0.6), 0.03, 12), kit.metal(), frame, [
            opening.x * w,
            0,
            opening.z * d,
          ])
          .rotation.copy(hole.rotation);
      }
      break;
    }
    case "button": {
      body(kit.metal("#9ea4a9", 0.35), h * 0.45, -h * 0.275);
      kit.mesh(kit.cylinder(Math.min(w, d) * 0.3, h * 0.55, 24), material, frame, [
        0,
        h * 0.225,
        0,
      ]);
      break;
    }
    case "switch": {
      body(material, h * 0.7, -h * 0.15);
      kit.mesh(kit.box(w * 0.25, h * 0.3, d * 0.35), kit.plastic("#2b2f33"), frame, [
        w * 0.15,
        h * 0.35,
        0,
      ]);
      break;
    }
    case "potentiometer": {
      body(material, h * 0.55, -h * 0.225);
      const knob = Math.min(w, d) * 0.3;
      kit.mesh(kit.cylinder(knob, h * 0.45, 24), kit.plastic("#e8e6df"), frame, [0, h * 0.275, 0]);
      kit.mesh(kit.box(knob * 1.6, 0.01, knob * 0.25), kit.plastic("#555"), frame, [
        0,
        h / 2 + 0.006,
        0,
      ]);
      break;
    }
    case "resistor":
    case "inductor":
    case "diode": {
      const smd = feature.sizeMm.height <= 1.2;
      if (smd) {
        body(kit.plastic(feature.kind === "resistor" ? "#1d1f20" : feature.material.color));
        // Tinned end caps along the longer axis.
        const alongX = w >= d;
        const cap = kit.box(alongX ? w * 0.18 : w * 1.02, h * 1.02, alongX ? d * 1.02 : d * 0.18);
        for (const side of [-1, 1])
          kit.mesh(cap, kit.metal("#cfd3d6"), frame, [
            alongX ? side * w * 0.41 : 0,
            0,
            alongX ? 0 : side * d * 0.41,
          ]);
      } else {
        const length = Math.max(w, d),
          radius = Math.min(h, Math.min(w, d)) / 2;
        const axial = kit.mesh(kit.cylinder(radius, length * 0.6, 20), material, frame);
        axial.rotation.z = w >= d ? Math.PI / 2 : 0;
        axial.rotation.x = w >= d ? 0 : Math.PI / 2;
        const lead = kit.mesh(kit.cylinder(S(0.25), length, 8), kit.metal(), frame);
        lead.rotation.copy(axial.rotation);
        if (feature.kind === "diode") {
          const band = kit.mesh(
            kit.cylinder(radius * 1.03, length * 0.08, 20),
            kit.plastic("#d9d9d9"),
            frame,
          );
          band.rotation.copy(axial.rotation);
          band.position.set(w >= d ? length * 0.22 : 0, 0, w >= d ? 0 : length * 0.22);
        }
      }
      break;
    }
    case "capacitor": {
      if (feature.shape === "cylinder") {
        body();
        const r = Math.min(w, d) / 2;
        kit.mesh(kit.cylinder(r * 0.98, 0.004, 32), kit.metal("#c2c6ca"), frame, [
          0,
          top + 0.002,
          0,
        ]);
        kit.mesh(kit.box(r * 1.4, 0.006, r * 0.08), kit.plastic("#555b60"), frame, [
          0,
          top + 0.005,
          0,
        ]).rotation.y = Math.PI / 4;
        kit.mesh(kit.box(r * 1.4, 0.006, r * 0.08), kit.plastic("#555b60"), frame, [
          0,
          top + 0.005,
          0,
        ]).rotation.y = -Math.PI / 4;
      } else {
        body();
        const alongX = w >= d;
        const cap = kit.box(alongX ? w * 0.16 : w * 1.02, h * 1.02, alongX ? d * 1.02 : d * 0.16);
        for (const side of [-1, 1])
          kit.mesh(cap, kit.metal("#cfd3d6"), frame, [
            alongX ? side * w * 0.42 : 0,
            0,
            alongX ? 0 : side * d * 0.42,
          ]);
      }
      break;
    }
    case "transistor": {
      if (feature.shape === "cylinder") {
        // TO-92: a cylinder with a flat face.
        const r = Math.min(w, d) / 2;
        kit.mesh(new THREE.CylinderGeometry(r, r, h, 24, 1, false, 0, Math.PI), material, frame);
        kit.mesh(kit.box(r * 2, h, 0.004), material, frame);
      } else body();
      label(feature.label);
      break;
    }
    case "crystal":
    case "rf-shield":
      body(kit.metal(feature.material.color, 0.3));
      label(feature.label, "#40464b");
      break;
    case "led": {
      if (feature.sizeMm.height <= 1.5) {
        body(kit.plastic("#f3f1ea"));
        kit.mesh(
          kit.box(w * 0.6, 0.006, d * 0.6),
          kit.material({
            kind: "glass",
            color: feature.material.color,
            metalness: 0,
            roughness: 0.1,
            emissive: feature.material.color,
          }),
          frame,
          [0, top + 0.003, 0],
        );
      } else {
        const r = Math.min(w, d) / 2;
        const lens = kit.material({
          kind: "glass",
          color: feature.material.color,
          metalness: 0,
          roughness: 0.1,
          emissive: feature.material.color,
        });
        kit.mesh(kit.cylinder(r, h - r, 24), lens, frame, [0, -r / 2, 0]);
        kit.mesh(
          kit.geometry(
            `dome:${r}`,
            () => new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
          ),
          lens,
          frame,
          [0, h / 2 - r, 0],
        );
        kit.mesh(kit.cylinder(r * 1.15, S(1), 24), lens, frame, [0, -h / 2 + S(0.5), 0]);
      }
      break;
    }
    case "display": {
      body();
      const screen = kit.material({
        kind: "glass",
        color: "#0f2633",
        metalness: 0,
        roughness: 0.08,
        emissive: "#0c2230",
        opacity: 0.95,
      });
      kit.mesh(
        kit.box(w * 0.86, 0.008, d * 0.72),
        screen,
        frame,
        [0, top + 0.004, 0],
        "display-screen",
      );
      label(feature.label, "#9ad8ff");
      break;
    }
    case "sensor-element": {
      if (feature.shape === "cylinder") {
        // Transducer can with a dark protective mesh, as on ultrasonic and gas sensors.
        body(kit.metal(feature.material.color, 0.35));
        const r = Math.min(w, d) / 2;
        const meshMap = meshTexture();
        const grille = meshMap
          ? new THREE.MeshStandardMaterial({
              color: "#ffffff",
              map: meshMap,
              roughness: 0.85,
              metalness: 0.3,
            })
          : kit.plastic("#2c2f31", 0.95);
        kit.mesh(
          kit.cylinder(r * 0.82, 0.006, 32),
          grille,
          frame,
          [0, top + 0.003, 0],
          "sensor-mesh",
        );
        kit.mesh(new THREE.TorusGeometry(r * 0.9, r * 0.06, 8, 32), kit.metal("#d6d9dc"), frame, [
          0,
          top,
          0,
        ]).rotation.x = Math.PI / 2;
      } else body();
      break;
    }
    case "antenna": {
      // PCB trace antenna: meander of thin traces on the antenna keep-out area.
      body(kit.plastic(darker(feature.material.color, 0.95)), Math.min(h, S(0.2)));
      const turns = Math.max(3, Math.round(w / S(2.5)));
      const trace = kit.box(S(0.5), S(0.05), d * 0.8);
      kit.instances(
        trace,
        kit.gold(),
        Array.from(
          { length: turns },
          (_, i) =>
            new THREE.Vector3(-w / 2 + (w * (i + 0.5)) / turns, Math.min(h, S(0.2)) / 2 + 0.002, 0),
        ),
        frame,
        "antenna-traces",
      );
      break;
    }
    case "motor-shaft": {
      const shaft = kit.mesh(
        kit.cylinder(Math.min(w, d) / 2, h, 20),
        kit.metal("#d2d5d8", 0.2),
        frame,
      );
      shaft.name = "motor-shaft";
      break;
    }
    case "fan-blade": {
      const r = Math.min(w, d) / 2;
      const count = Math.max(3, Math.min(16, feature.array?.columns ?? 5));
      kit.mesh(kit.cylinder(r * 0.28, h, 24), material, frame);
      for (let i = 0; i < count; i++) {
        const blade = kit.mesh(kit.box(r * 0.7, h * 0.25, r * 0.28), material, frame, [
          Math.cos((i * 2 * Math.PI) / count) * r * 0.6,
          0,
          Math.sin((i * 2 * Math.PI) / count) * r * 0.6,
        ]);
        blade.rotation.set(0.35, (-i * 2 * Math.PI) / count, 0);
      }
      break;
    }
    case "tube": {
      const r = Math.min(h, d) / 2;
      const wall = kit.mesh(
        new THREE.CylinderGeometry(r, r, w, 24, 1, true),
        kit.material({
          ...feature.material,
          opacity: 0.85,
          kind: feature.material.kind === "glass" ? "glass" : feature.material.kind,
        }),
        frame,
      );
      (wall.material as THREE.Material).side = THREE.DoubleSide;
      wall.rotation.z = Math.PI / 2;
      break;
    }
    case "cable": {
      const length = Math.max(w, d),
        r = Math.max(Math.min(h, Math.min(w, d)) / 2, S(0.3));
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-length / 2, 0, 0),
        new THREE.Vector3(-length / 6, r, r),
        new THREE.Vector3(length / 6, -r, -r),
        new THREE.Vector3(length / 2, 0, 0),
      ]);
      const cable = kit.mesh(new THREE.TubeGeometry(curve, 32, r, 10, false), material, frame);
      if (d > w) cable.rotation.y = Math.PI / 2;
      break;
    }
    case "mounting-hole": {
      const r = Math.min(w, d) / 2;
      const ring = kit.mesh(
        kit.geometry(`mount:${r}`, () => new THREE.RingGeometry(r, r * 1.6, 28)),
        kit.gold(),
        frame,
        [0, top + 0.003, 0],
        "mounting-hole",
      );
      ring.rotation.x = -Math.PI / 2;
      kit.mesh(kit.cylinder(r * 0.98, 0.006, 24), kit.plastic("#e9ebe6", 0.9), frame, [
        0,
        top + 0.001,
        0,
      ]);
      break;
    }
    case "heatsink": {
      const fins = Math.max(4, Math.round(feature.sizeMm.width / 2));
      body(kit.metal(feature.material.color, 0.4), h * 0.25, -h * 0.375);
      kit.instances(
        kit.box((w / fins) * 0.45, h * 0.75, d),
        kit.metal(feature.material.color, 0.4),
        Array.from(
          { length: fins },
          (_, i) => new THREE.Vector3(-w / 2 + (w * (i + 0.5)) / fins, h * 0.125, 0),
        ),
        frame,
        "heatsink-fins",
      );
      break;
    }
    case "buzzer": {
      body();
      kit.mesh(kit.cylinder(Math.min(w, d) * 0.08, 0.01, 16), kit.plastic("#050505"), frame, [
        0,
        top + 0.004,
        0,
      ]);
      break;
    }
    case "relay":
      body();
      label(feature.label, "#f5f7f6");
      break;
    case "label":
      label(feature.label, feature.material.color);
      break;
    default:
      body();
      label(feature.label);
  }
}

const TERMINAL_LENGTH_MM: Record<Terminal["terminalType"], number> = {
  "header-pin": 6,
  "header-socket": 0,
  "dip-lead": 0,
  "smd-lead": 1,
  "screw-terminal": 0,
  "wire-lead": 10,
  pad: 0,
  "connector-contact": 0.8,
  "spring-contact": 0.8,
  other: 0.8,
};

/**
 * Conductors at the terminal attachment points. Header posts end at the attachment
 * point, DIP leads pass through it down to the seating plane, wire leads end in a
 * stripped tip there. Repeated shapes are instanced.
 */
function buildTerminals(kit: Kit, terminals: Terminal[], features: Feature[], bodies: BodyPart[]) {
  const posts: { centre: THREE.Vector3; length: number }[] = [],
    pads: THREE.Vector3[] = [],
    contacts: THREE.Vector3[] = [],
    screws: THREE.Vector3[] = [];
  const screwBlocks = new Set(
    features.filter((feature) => feature.kind === "screw-terminal").map((feature) => feature.id),
  );
  for (const terminal of terminals) {
    // Explicit lead geometry already reaches this physical contact. Keep its pin target,
    // but do not draw a second synthetic wire over the supplied lead.
    if (
      terminal.featureId &&
      (terminal.terminalType === "wire-lead" || terminal.featureId.startsWith("pin-geometry-")) &&
      features.some((feature) => feature.id === terminal.featureId)
    )
      continue;
    if (terminal.geometryEvidence.status === "UNKNOWN") continue;
    const tip = sv(terminal.positionMm);
    const exit = new THREE.Vector3(...EXIT_VECTOR[terminal.exit]);
    const length = S(TERMINAL_LENGTH_MM[terminal.terminalType]);
    switch (terminal.terminalType) {
      case "header-pin":
        // A square post whose free end is the attachment point; a vertical post runs
        // down to the seating plane, as a header pin into a breadboard.
        if (exit.y > 0.5) {
          const full = Math.max(length, tip.y);
          posts.push({ centre: tip.clone().addScaledVector(exit, -full / 2), length: full });
        } else if (exit.y < -0.5)
          posts.push({ centre: tip.clone().addScaledVector(exit, -length / 2), length });
        else {
          const post = kit.mesh(
            kit.box(S(0.64), S(0.64), length),
            kit.gold(),
            kit.group,
            tip.clone().addScaledVector(exit, -length / 2),
            `terminal:${terminal.id}`,
          );
          post.lookAt(post.position.clone().add(exit));
        }
        break;
      case "dip-lead": {
        // Flat lead: horizontal shoulder from the body, then down to the seating plane.
        // Narrow lower lead (0.5 mm) into the board, wider upper lead (0.8 mm) to the
        // shoulder, then a horizontal shoulder back into the package side.
        const lead = kit.metal("#cfd3d6", 0.25);
        const lower = Math.max(tip.y * 0.45, S(0.4));
        const parts = [
          kit.mesh(
            kit.box(S(0.5), lower, S(0.25)),
            lead,
            kit.group,
            [tip.x, lower / 2, tip.z],
            `terminal:${terminal.id}`,
          ),
          kit.mesh(
            kit.box(S(0.8), Math.max(tip.y - lower, S(0.2)) + S(0.25), S(0.25)),
            lead,
            kit.group,
            [tip.x, lower + Math.max(tip.y - lower, S(0.2)) / 2, tip.z],
            `terminal:${terminal.id}:upper`,
          ),
          kit.mesh(
            kit.box(S(0.8), S(0.25), S(1)),
            lead,
            kit.group,
            tip.clone().addScaledVector(exit, -S(0.5)),
          ),
        ];
        if (Math.abs(exit.x) > 0.5) for (const part of parts) part.rotation.y = Math.PI / 2;
        break;
      }
      case "smd-lead": {
        const lead = kit.mesh(
          kit.box(S(0.4), S(0.2), length),
          kit.metal("#cfd3d6", 0.25),
          kit.group,
          tip.clone().addScaledVector(exit, -length / 2),
          `terminal:${terminal.id}`,
        );
        if (Math.abs(exit.x) > 0.5) lead.rotation.y = Math.PI / 2;
        break;
      }
      case "wire-lead": {
        // Documented leads use conventional colours; undocumented leads use their own name if it is a colour.
        const named = /\b(red|black|brown|orange|yellow|white|blue|green)\b/i
          .exec(terminal.name)?.[1]
          ?.toLowerCase();
        const palette: Record<string, string> = {
          red: "#c8312f",
          black: "#202224",
          brown: "#6b3f22",
          orange: "#e8862a",
          yellow: "#e7c52f",
          white: "#ececec",
          blue: "#2f62c8",
          green: "#2f9a4a",
        };
        const colour = named
          ? palette[named]!
          : terminal.kind === "ground"
            ? "#6b3f22"
            : terminal.kind === "power"
              ? "#c8312f"
              : terminal.kind
                ? "#e8862a"
                : "#8a9095";
        const start = tip.clone().addScaledVector(exit, -length);
        const insulated = new THREE.LineCurve3(start, tip.clone().addScaledVector(exit, -S(2)));
        kit.mesh(
          new THREE.TubeGeometry(insulated, 1, S(0.6), 10, false),
          kit.plastic(colour, 0.6),
          kit.group,
          undefined,
          `terminal:${terminal.id}`,
        );
        // The stripped, tinned end is the attachment point.
        kit.mesh(
          new THREE.TubeGeometry(
            new THREE.LineCurve3(tip.clone().addScaledVector(exit, -S(2)), tip),
            1,
            S(0.35),
            8,
            false,
          ),
          kit.metal("#d8b36a", 0.3),
          kit.group,
          undefined,
          `terminal:${terminal.id}:tip`,
        );
        break;
      }
      case "pad": {
        // A pad on an explicitly modelled through-hole is annular, not a solid
        // surface pad. Work in the PCB frame so rotated boards are supported.
        let plated = false;
        for (const board of bodies.filter((body) => body.role === "pcb")) {
          const rotation = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              board.rotationDeg.x * DEG,
              board.rotationDeg.y * DEG,
              board.rotationDeg.z * DEG,
              "XYZ",
            ),
          );
          const local = tip
            .clone()
            .sub(sv(board.positionMm))
            .applyQuaternion(rotation.clone().invert());
          const hole = board.cutouts.find(
            (c) =>
              c.kind === "hole" &&
              c.shape === "cylinder" &&
              c.sizeMm.height >= board.sizeMm.height * 0.98 &&
              Math.hypot(local.x - S(c.positionMm.x), local.z - S(c.positionMm.z)) < S(0.05) &&
              Math.abs(Math.abs(local.y) - S(board.sizeMm.height / 2)) < S(0.1),
          );
          if (!hole) continue;
          const inner = S(Math.min(hole.sizeMm.width, hole.sizeMm.depth)) / 2;
          const ring = kit.mesh(
            new THREE.RingGeometry(inner, inner * 1.55, 32),
            kit.gold(),
            kit.group,
            tip,
            `terminal:${terminal.id}`,
          );
          const side = local.y >= 0 ? 1 : -1;
          ring.quaternion
            .copy(rotation)
            .multiply(
              new THREE.Quaternion().setFromEuler(new THREE.Euler((-side * Math.PI) / 2, 0, 0)),
            );
          ring.position.add(new THREE.Vector3(0, side * S(0.02), 0).applyQuaternion(rotation));
          plated = true;
          break;
        }
        if (!plated) pads.push(tip);
        break;
      }
      case "screw-terminal":
        // A terminal block feature already draws its screws at these positions.
        if (!terminal.featureId || !screwBlocks.has(terminal.featureId)) screws.push(tip);
        break;
      case "header-socket":
        // The socket housing (feature) draws the opening; mark the contact inside it.
        contacts.push(tip.clone().add(new THREE.Vector3(0, -S(0.3), 0)));
        break;
      default:
        contacts.push(tip);
    }
  }
  // Posts of equal length share one instanced mesh.
  const byLength = new Map<number, THREE.Vector3[]>();
  for (const post of posts)
    byLength.set(post.length, [...(byLength.get(post.length) ?? []), post.centre]);
  for (const [length, centres] of byLength)
    kit.instances(
      kit.box(S(0.64), length, S(0.64)),
      kit.gold(),
      centres,
      kit.group,
      "terminal:header-posts",
    );
  kit.instances(kit.box(S(1.5), S(0.05), S(1.5)), kit.gold(), pads, kit.group, "terminal:pads");
  kit.instances(
    kit.box(S(0.8), S(0.8), S(0.8)),
    kit.metal(),
    contacts,
    kit.group,
    "terminal:contacts",
  );
  kit.instances(
    kit.cylinder(S(1.2), S(0.3), 20),
    kit.metal("#b9bdc1"),
    screws,
    kit.group,
    "terminal:screws",
  );
}

/** Builds the component; returns the group with userData.geometry = "engineered". */
export function buildEngineeredModel(
  engineering: Engineering,
  builders?: {
    body?: (body: BodyPart) => THREE.Group | null;
    feature?: (feature: Feature, terminals: Terminal[]) => THREE.Group | null;
    marking?: (
      text: string,
      color: string,
      width: number,
      height: number,
      position: THREE.Vector3,
      surface: string,
    ) => THREE.Group | null;
  },
): THREE.Group {
  const kit = new Kit();
  kit.group.name = "engineered-component";
  kit.group.userData["geometry"] = "engineered";
  kit.group.userData["contract"] = engineering.identity ? engineering.identity.modelNumber : "";
  const extents = new THREE.Vector3(
    S(engineering.dimensions.width.valueMm!) / 2,
    S(engineering.dimensions.height.valueMm!),
    S(engineering.dimensions.depth.valueMm!) / 2,
  );
  const dipPackage = /(?:^|[^a-z])(?:p|c|s)?dip[-\s]?\d+|\b\d+[-\s]?(?:p|c|s)?dip\b/i.test(
    engineering.identity.packageType ?? "",
  );
  for (const body of engineering.bodies) {
    const built = builders?.body?.(body);
    if (built) kit.group.add(built);
    else buildBody(kit, body, dipPackage);
  }
  for (const feature of engineering.features) {
    const built = builders?.feature?.(feature, engineering.terminals);
    if (built) kit.group.add(built);
    else buildFeature(kit, feature, engineering.terminals, extents, dipPackage);
  }
  for (const marking of engineering.markings) {
    const height = S(Math.max(marking.heightMm, 0.6));
    // Constrain printed markings to the closest axis-aligned surface containing their
    // anchor. This prevents long text from spilling off a small IC or package.
    const candidates = [...engineering.bodies, ...engineering.features]
      .filter((item) => !item.rotationDeg.x && !item.rotationDeg.y && !item.rotationDeg.z)
      .map((item) => {
        const p = item.positionMm;
        const s = item.sizeMm;
        const m = marking.positionMm;
        const top = marking.surface === "top" || marking.surface === "bottom";
        const side = marking.surface === "left" || marking.surface === "right";
        const u = side ? Math.abs(m.z - p.z) : Math.abs(m.x - p.x);
        const v = top ? Math.abs(m.z - p.z) : Math.abs(m.y - p.y);
        const width = side ? s.depth : s.width;
        const depth = top ? s.depth : s.height;
        const distance = top
          ? Math.abs(Math.abs(m.y - p.y) - s.height / 2)
          : side
            ? Math.abs(Math.abs(m.x - p.x) - s.width / 2)
            : Math.abs(Math.abs(m.z - p.z) - s.depth / 2);
        return { width: width - 2 * u, height: depth - 2 * v, distance };
      })
      .filter((item) => item.width > 0 && item.height > 0)
      .sort((a, b) => a.distance - b.distance);
    const surface = candidates[0];
    const width = Math.min(
      height * Math.max(2, marking.text.length * 0.7),
      surface ? S(surface.width) * 0.9 : Infinity,
    );
    const depth = Math.min(height * 1.4, surface ? S(surface.height) * 0.9 : Infinity);
    const position = sv(marking.positionMm).add(
      new THREE.Vector3(0, marking.surface === "top" ? 0.003 : 0, 0),
    );
    const built = builders?.marking?.(
      marking.text,
      marking.color,
      width,
      depth,
      position,
      marking.surface,
    );
    if (built) {
      kit.group.add(built);
      continue;
    }
    printed(kit, marking.text, marking.color, width, depth, position, marking.surface);
  }
  // Functional legends are derived from documented terminal names. They are
  // annotations for the user, not a claim that the board's silkscreen is identical.
  const board = engineering.bodies.find(
    (body) =>
      body.material.kind === "pcb" &&
      !body.rotationDeg.x &&
      !body.rotationDeg.y &&
      !body.rotationDeg.z,
  );
  if (board && engineering.terminals.length <= 60) {
    const y = S(board.positionMm.y + board.sizeMm.height / 2) + 0.004;
    for (const terminal of engineering.terminals) {
      if (!terminal.name || !["DOCUMENTED", "DERIVED"].includes(terminal.geometryEvidence.status))
        continue;
      const x = terminal.positionMm.x - board.positionMm.x;
      const z = terminal.positionMm.z - board.positionMm.z;
      if (Math.abs(x) > board.sizeMm.width / 2 || Math.abs(z) > board.sizeMm.depth / 2) continue;
      const pitch = terminal.pitchMm ?? 2.54;
      const width = Math.min(pitch * 0.8, 2.1);
      const labelX = terminal.positionMm.x - Math.sign(x) * 1.5;
      printed(
        kit,
        terminal.name,
        "#f2f3e8",
        S(width),
        S(Math.min(pitch * 0.45, 1)),
        new THREE.Vector3(S(labelX), y, S(terminal.positionMm.z)),
        "top",
      );
    }
  }
  buildTerminals(kit, engineering.terminals, engineering.features, engineering.bodies);
  return kit.group;
}

/**
 * Draws a verified ready-made package model (Sprint 6 Part 2). Each GLB node becomes one
 * mesh; lead meshes keep their terminal number in `userData.terminalNumber`, so the
 * drawn leads, the pin targets and the wire ends all come from the same mapped mesh.
 * Millimetres -> scene units happens here exactly once.
 */
export function buildImportedModel(
  engineering: Engineering,
  asset: ComponentAssetRef,
  parsed: ParsedAsset,
): THREE.Group {
  const kit = new Kit();
  kit.group.name = "imported-component";
  kit.group.userData["geometry"] = "imported";
  kit.group.userData["asset"] = asset.id;
  const terminalByNode = new Map(
    asset.terminals.map((terminal) => [terminal.node, terminal.number]),
  );
  const body = new THREE.Box3();
  for (const node of parsed.nodes) {
    const positions = new Float32Array(node.positionsMm.length);
    for (let i = 0; i < positions.length; i++) positions[i] = S(node.positionsMm[i]!);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(node.indices, 1));
    if (node.normals) geometry.setAttribute("normal", new THREE.BufferAttribute(node.normals, 3));
    else geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const material = new THREE.MeshStandardMaterial({
      metalness: node.metalness,
      roughness: node.roughness,
    });
    material.color.setRGB(node.color[0], node.color[1], node.color[2], THREE.LinearSRGBColorSpace);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = node.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const number = terminalByNode.get(node.name);
    if (number !== undefined) mesh.userData["terminalNumber"] = number;
    else body.union(geometry.boundingBox!);
    kit.group.add(mesh);
  }
  // Printed marking from the documents (e.g. the part number), on the body's top face.
  const marking = engineering.markings.find((item) => item.surface === "top" && item.text.trim());
  if (marking && !body.isEmpty()) {
    const size = body.getSize(new THREE.Vector3());
    const centre = body.getCenter(new THREE.Vector3());
    printed(
      kit,
      marking.text,
      marking.color,
      Math.min(size.x * 0.75, S(Math.max(marking.heightMm, 0.8)) * marking.text.length * 0.8),
      Math.min(size.z * 0.3, S(Math.max(marking.heightMm, 0.8)) * 1.4),
      new THREE.Vector3(centre.x, body.max.y + 0.002, centre.z),
      "top",
    );
  }
  return kit.group;
}
