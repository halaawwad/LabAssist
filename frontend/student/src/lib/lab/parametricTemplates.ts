import { templateContactLayout } from "../../../../../backend/api/src/generated-catalog/render-constraints";
import * as THREE from "three";
import type { BuildOperation, Template } from "../../../../../shared/lab/buildPlan";
import { MM_PER_SCENE_UNIT, type Feature } from "../../../../../shared/lab/generatedComponent";

/** Local centred geometries; input dimensions and pitch are physical millimetres. */
export function buildParametricTemplate(
  template: Template,
  part: Feature,
  parameters: NonNullable<BuildOperation["parameters"]> = {},
): THREE.Group {
  const s = 1 / MM_PER_SCENE_UNIT,
    w = part.sizeMm.width * s,
    h = part.sizeMm.height * s,
    d = part.sizeMm.depth * s;
  const root = new THREE.Group();
  root.name = `feature:${part.kind}:${part.id}`;
  root.userData["template"] = template;
  const mat = (color: string, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness: metalness ? 0.3 : 0.55 });
  const body = new THREE.MeshStandardMaterial({
      color: part.material.color,
      metalness: part.material.metalness,
      roughness: part.material.roughness,
    }),
    metal = mat("#c7cbd0", 0.9),
    dark = mat("#24292b"),
    gold = mat("#cab67d", 0.8);
  const box = (
    x: number,
    y: number,
    z: number,
    px: number,
    py: number,
    pz: number,
    m: THREE.Material,
    name = "",
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m);
    mesh.position.set(px, py, pz);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  // The shared contract validates the layout exactly as the backend does, and throws when it cannot be built.
  const layout = templateContactLayout(template, part.sizeMm, parameters),
    scaled = (p: [number, number, number]) => p.map((v) => v * s) as [number, number, number];
  const pinCount = layout?.count ?? 0,
    pitch = (layout?.pitch ?? 0) * s;
  if (["dip", "soic", "sot", "qfp", "qfn", "lga"].includes(template)) {
    box(w, h, d, 0, 0, 0, body, "package-body");
    const marker = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, d) * 0.055, 16), dark);
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(-w * 0.37, h / 2 + 0.0003, -d * 0.35);
    marker.name = "pin-one";
    root.add(marker);
    if (template === "qfp" || template === "qfn" || template === "lga") {
      const n = pinCount / 4;
      const contactPoints = layout!.contacts.map(scaled);
      for (let i = 0; i < n; i++) {
        const t = (i - (n - 1) / 2) * pitch;
        for (const sign of [-1, 1]) {
          const contact = contactPoints[i * 4 + (sign === -1 ? 0 : 2)]!,
            adjacent = contactPoints[i * 4 + (sign === -1 ? 1 : 3)]!;
          if (template === "qfp") {
            const thick = Math.max(h * 0.09, 0.04 * s),
              lead = Math.min(pitch * 0.45, Math.min(w, d) * 0.06);
            const a = box(
              w * 0.18,
              thick,
              lead,
              sign * w * 0.55,
              -h * 0.38,
              t,
              metal,
              "package-lead",
            );
            a.rotation.z = sign * 0.28;
            box(w * 0.1, thick, lead, ...contact, metal, "package-foot");
            const b = box(
              lead,
              thick,
              d * 0.18,
              t,
              -h * 0.38,
              sign * d * 0.55,
              metal,
              "package-lead",
            );
            b.rotation.x = -sign * 0.28;
            box(lead, thick, d * 0.1, ...adjacent, metal, "package-foot");
          } else {
            box(
              w * 0.12,
              h * 0.06,
              Math.min(pitch * 0.5, d * 0.1),
              ...contact,
              metal,
              "package-contact",
            );
            box(
              Math.min(pitch * 0.5, w * 0.1),
              h * 0.06,
              d * 0.12,
              ...adjacent,
              metal,
              "package-contact",
            );
          }
        }
      }
    } else {
      const n = Math.ceil(pinCount / 2);
      const contactPoints = layout!.contacts.map(scaled);
      for (let i = 0; i < pinCount; i++) {
        const side = i < n ? -1 : 1,
          index = i < n ? i : i - n,
          sideCount = i < n ? n : pinCount - n;
        const z = (index - (sideCount - 1) / 2) * pitch;
        const width = template === "dip" ? w * 0.2 : w * 0.15;
        const lead = box(
          width,
          h * 0.16,
          Math.min(pitch * 0.5, d * 0.13),
          side * (w / 2 + width * 0.28),
          -h * 0.35,
          z,
          metal,
          "package-lead",
        );
        if (template !== "dip") {
          lead.rotation.z = side * 0.35;
          box(
            width * 0.55,
            h * 0.08,
            Math.min(pitch * 0.5, d * 0.13),
            ...contactPoints[i]!,
            metal,
            "package-foot",
          );
        }
      }
    }
  } else if (template === "sensor-can") {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, -d / 2);
    shape.lineTo(w / 2, -d / 2);
    shape.lineTo(w / 2, d / 2);
    shape.lineTo(-w / 2, d / 2);
    shape.closePath();
    const radius = Math.min(((parameters.openingMm ?? 0.5) * s) / 2, w * 0.2, d * 0.2);
    const hole = new THREE.Path();
    hole.absarc(0, 0, radius, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const mesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 24 }),
      metal,
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -h / 2;
    mesh.name = "sensor-can-with-opening";
    root.add(mesh);
  } else if (template === "round-can") {
    // Cylindrical metal can, optionally with a dark top opening (transducer face, buzzer port).
    const radius = Math.min(w, d) / 2,
      opening = Math.min(((parameters.openingMm ?? 0) * s) / 2, radius * 0.92);
    const can = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, h, 40), metal);
    can.name = "round-can";
    can.castShadow = can.receiveShadow = true;
    root.add(can);
    if (opening > 0) {
      const face = new THREE.Mesh(new THREE.CylinderGeometry(opening, opening, h * 0.02, 40), dark);
      face.position.y = h / 2 + 0.0004;
      face.name = "round-can-opening";
      root.add(face);
    }
  } else if (template.startsWith("smd-")) {
    const color = template === "smd-led" ? "#d7d19a" : part.material.color;
    box(w * 0.72, h, d, 0, 0, 0, mat(color), "smd-body");
    for (const side of [-1, 1])
      box(w * 0.14, h * 0.98, d, side * w * 0.43, 0, 0, metal, "smd-contact");
    if (template === "smd-diode")
      box(w * 0.06, h * 0.03, d * 0.9, -w * 0.26, h * 0.505, 0, mat("#ededdf"), "polarity-mark");
  } else if (template === "electrolytic") {
    const radius = Math.min(w, d) / 2;
    const can = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, h * 0.9, 32), body);
    can.position.y = -h * 0.05;
    can.name = "capacitor-sleeve";
    root.add(can);
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.93, radius * 0.93, h * 0.04, 32),
      metal,
    );
    cap.position.y = h * 0.42;
    cap.name = "capacitor-cap";
    root.add(cap);
    for (const x of [-1, 1]) {
      const lead = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.07, radius * 0.07, h * 0.18, 10),
        metal,
      );
      lead.position.set(x * radius * 0.45, -h * 0.49, 0);
      lead.name = "capacitor-lead";
      root.add(lead);
    }
  } else if (template === "jst" || template === "usb") {
    const wall = Math.min(w, d, h) * 0.12,
      count = layout!.count;
    box(w, wall, d, 0, -h / 2 + wall / 2, 0, body, "connector-floor");
    for (const side of [-1, 1])
      box(wall, h, d, (side * (w - wall)) / 2, 0, 0, body, "connector-wall");
    box(w - 2 * wall, h, wall, 0, 0, d / 2 - wall / 2, body, "connector-back");
    const contactPitch = pitch,
      contactPositions = layout!.contacts.map(scaled);
    for (let i = 0; i < count; i++) {
      const x = contactPositions[i]![0];
      box(
        Math.min(wall * 0.5, ((w - 2 * wall) / count) * 0.3),
        wall * 0.35,
        d * 0.6,
        x,
        -h / 2 + wall * 1.3,
        0,
        gold,
        "connector-contact",
      );
      if (template === "jst" && i < count - 1)
        box(
          wall * 0.35,
          h * 0.65,
          d * 0.6,
          x + contactPitch / 2,
          -h * 0.12,
          0,
          body,
          "connector-divider",
        );
    }
    if (template === "usb") {
      box(w, wall, d, 0, h / 2 - wall / 2, 0, body, "connector-roof");
      box(w * 0.68, h * 0.16, d * 0.7, 0, -h * 0.12, 0, dark, "usb-tongue");
    }
  } else if (template === "button" || template === "switch") {
    box(w, h * 0.6, d, 0, -h * 0.2, 0, body, "switch-housing");
    if (template === "button") {
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(Math.min(w, d) * 0.26, Math.min(w, d) * 0.26, h * 0.4, 24),
        dark,
      );
      cap.position.y = h * 0.3;
      root.add(cap);
    } else box(w * 0.3, h * 0.45, d * 0.4, 0, h * 0.24, 0, dark, "switch-actuator");
  }
  root.position.set(part.positionMm.x * s, part.positionMm.y * s, part.positionMm.z * s);
  root.rotation.set(
    (part.rotationDeg.x * Math.PI) / 180,
    (part.rotationDeg.y * Math.PI) / 180,
    (part.rotationDeg.z * Math.PI) / 180,
    "XYZ",
  );
  return root;
}
