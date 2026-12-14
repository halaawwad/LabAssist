export * from "./generated-models";
import { buildModel as buildGeneratedCatalogModel } from "./generated-models";
import { buildSoyoBipolar } from "./soyo-bipolar";
// Procedural, realistic-looking 3D models for each catalog part (vanilla Three.js).
// Origin = part center on the ground (y = 0). Pins are added separately by the engine
// at pinLocal() positions, so models keep their pin rows near the top edges.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { detailPackage, type DetailKind } from "./uno-detail/packages.js";
import { buildPi3Detail } from "./uno-detail/pi3.js";
import { buildNanoDetail } from "./uno-detail/nano.js";
import { buildMegaDetail } from "./uno-detail/mega.js";
import { buildEsp32Detail } from "./uno-detail/esp32.js";
import { buildNodeDetail } from "./uno-detail/nodemcu.js";
import { buildUnoDetail } from "./uno-detail/uno.js";
import { pinLocal, type PartDef } from "./catalog";

const std = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...o });
const metal = (color = "#c8ccd0") => std(color, { metalness: 0.9, roughness: 0.28 });
const plastic = (color: string) => std(color, { roughness: 0.42 });
const glass = (color: string, opacity = 0.7) =>
  new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.12,
    transmission: 0.4,
    transparent: true,
    opacity,
    emissive: color,
    emissiveIntensity: 0.25,
  });

type V3 = [number, number, number];

class B {
  g = new THREE.Group();
  boards: { w: number; d: number; holes: readonly (readonly [number, number])[] }[] = [];
  chips: { x: number; z: number; w: number; d: number }[] = [];
  package(
    kind: DetailKind,
    w: number,
    h: number,
    d: number,
    x = 0,
    y = PCB_T,
    z = 0,
    rot = 0,
    options: Record<string, unknown> = {},
  ) {
    const group = detailPackage(kind, w, h, d, options);
    group.position.set(x, y, z);
    group.rotation.y = rot;
    this.g.add(group);
    return group;
  }
  add(geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, rot: V3 = [0, 0, 0]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.castShadow = m.receiveShadow = true;
    m.raycast = () => {};
    this.g.add(m);
    return m;
  }
  box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, rot?: V3) {
    const r = Math.min(w, h, d) * 0.08;
    const geo =
      Math.min(w, h, d) > 0.055
        ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, 0.02))
        : new THREE.BoxGeometry(w, h, d);
    return this.add(geo, mat, [x, y + h / 2, z], rot);
  }
  cyl(r: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 24, rTop = r) {
    return this.add(new THREE.CylinderGeometry(rTop, r, h, seg), mat, [x, y + h / 2, z]);
  }
  /** cylinder lying along X */
  cylX(r: number, len: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 24) {
    return this.add(
      new THREE.CylinderGeometry(r, r, len, seg),
      mat,
      [x, y, z],
      [0, 0, Math.PI / 2],
    );
  }
  /** cylinder lying along Z */
  cylZ(r: number, len: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 24) {
    return this.add(
      new THREE.CylinderGeometry(r, r, len, seg),
      mat,
      [x, y, z],
      [Math.PI / 2, 0, 0],
    );
  }
}

const PCB_T = 0.06;

/** Printed details use local canvas textures, so models need no external assets. */
function printSurface(
  b: B,
  width: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  resolution: [number, number] = [512, 256],
) {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = resolution[0];
  canvas.height = resolution[1];
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  draw(ctx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.75,
    alphaTest: 0.04,
    map,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  b.add(new THREE.PlaneGeometry(width, depth), material, [x, y, z], [-Math.PI / 2, 0, 0]);
}

function marking(
  b: B,
  text: string,
  width: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  color = "#ecf2ef",
  fontSize = 56,
) {
  printSurface(b, width, depth, x, y, z, (ctx) => {
    ctx.fillStyle = color;
    ctx.font = `bold ${fontSize}px monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 256, 128, 490);
  });
}

function meshScreenMaterial(): THREE.MeshStandardMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.strokeStyle = "#c4cbcd";
  ctx.lineWidth = 3;
  for (let p = 0; p <= 256; p += 12) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(256, p);
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map,
    metalness: 0.8,
    roughness: 0.38,
    transparent: true,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
  });
}

function meshCap(b: B, radius: number, x: number, y: number, z: number) {
  b.cyl(radius, 0.008, std("#38414a", { roughness: 0.85 }), x, y, z, 40);
  printSurface(b, radius * 1.85, radius * 1.85, x, y + 0.009, z, (ctx) => {
    ctx.strokeStyle = "#bfc8ce";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 18) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
    }
    for (let i = 0; i <= 256; i += 12) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
  });
  b.add(
    new THREE.TorusGeometry(radius * 0.99, 0.02, 8, 40),
    metal("#c1c9ce"),
    [x, y + 0.015, z],
    [Math.PI / 2, 0, 0],
  );
}

function pcb(
  b: B,
  w: number,
  d: number,
  color: string,
  holes = true,
  mountingPositions?: readonly (readonly [number, number])[],
) {
  const mounts =
    mountingPositions ??
    ([
      [-w / 2 + 0.12, -d / 2 + 0.12],
      [w / 2 - 0.12, -d / 2 + 0.12],
      [-w / 2 + 0.12, d / 2 - 0.12],
      [w / 2 - 0.12, d / 2 - 0.12],
    ] as const);
  b.boards.push({ w, d, holes: holes ? mounts : [] });
  const shape = new THREE.Shape();
  const r = Math.min(w, d) * 0.045;
  shape.moveTo(-w / 2 + r, -d / 2);
  shape.lineTo(w / 2 - r, -d / 2);
  shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  shape.lineTo(w / 2, d / 2 - r);
  shape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
  shape.lineTo(-w / 2 + r, d / 2);
  shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
  shape.lineTo(-w / 2, -d / 2 + r);
  shape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  if (holes && w > 0.9 && d > 0.7) {
    for (const [x, z] of mounts) {
      const hole = new THREE.Path();
      hole.absarc(x, -z, mountingPositions ? 0.065 : 0.045, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
  }
  b.add(
    new THREE.ExtrudeGeometry(shape, { depth: PCB_T, bevelEnabled: false, curveSegments: 10 }),
    std(color, { roughness: 0.65 }),
    [0, 0, 0],
    [-Math.PI / 2, 0, 0],
  );
  if (holes && w > 0.9 && d > 0.7) {
    const ring = metal("#d4b45a");
    for (const [x, z] of mounts) {
      b.add(
        new THREE.TorusGeometry(mountingPositions ? 0.085 : 0.06, 0.02, 6, 24),
        ring,
        [x, PCB_T + 0.005, z],
        [Math.PI / 2, 0, 0],
      );
    }
  }
}

/** Black female/male header strips under every pin row. */
function headers(b: B, def: PartDef, _top?: number) {
  const top = 0.2;
  const rows = new Map<number, number[]>();
  def.pins.forEach((_, i) => {
    const [x, , z] = pinLocal(def, i);
    rows.set(z, [...(rows.get(z) ?? []), x]);
  });
  const mat = plastic("#1b1d1f");
  for (const [z, xs] of rows) {
    const min = Math.min(...xs) - 0.1;
    const max = Math.max(...xs) + 0.1;
    const h = Math.max(0.05, top - PCB_T);
    b.box(max - min, h, 0.16, mat, (min + max) / 2, PCB_T, z);
    for (const x of xs) {
      b.box(0.065, 0.006, 0.065, plastic("#080a0b"), x, top, z);
      b.box(0.035, 0.09, 0.035, metal("#c7ae66"), x, top + 0.005, z);
    }
  }
}

function chip(b: B, w: number, d: number, x = 0, z = 0, legs = true, color = "#18191b") {
  b.chips.push({ x, z, w, d });
  if (!legs) {
    b.box(w, 0.07, d, plastic(color), x, PCB_T, z);
    b.cyl(0.015, 0.002, plastic("#090b0d"), x - w * 0.3, PCB_T + 0.071, z - d * 0.3, 12);
    return;
  }
  const n = Math.max(2, Math.round(w / 0.1));
  b.package("soic", w, 0.09, d + 0.14, x, PCB_T, z, 0, {
    n: n * 2,
    bodyL: w * 20,
    bodyW: d * 20,
    span: (d + 0.14) * 20,
    pitch: (w * 20) / n,
    h: 1.4,
    text: [],
  });
}

/** Hollow metal connector, not a solid silver box. */
function usbPort(b: B, x: number, z: number, w = 0.45, d = 0.5, h = 0.32, rotY = 0) {
  b.package(h > 0.3 ? "usbB" : "usbMicro", w, h, d, x, PCB_T, z, rotY);
}
function smd(b: B, x: number, z: number, color = "#7a5a3a") {
  const terminalMat = metal("#d2d6d5");
  b.box(0.095, 0.012, 0.062, terminalMat, x, PCB_T, z);
  b.box(0.058, 0.03, 0.05, std(color), x, PCB_T + 0.006, z);
  for (const side of [-1, 1])
    b.box(0.021, 0.032, 0.052, terminalMat, x + side * 0.037, PCB_T + 0.004, z);
}

function terminal(b: B, n: number, x: number, z: number, color = "#2f6fd6") {
  const w = n * 0.2;
  b.box(w, 0.28, 0.32, plastic(color), x, PCB_T, z);
  for (let i = 0; i < n; i++) {
    const sx = x - w / 2 + 0.1 + i * 0.2;
    b.cyl(0.055, 0.012, metal(), sx, PCB_T + 0.28, z, 16);
    b.box(0.08, 0.003, 0.012, plastic("#28323a"), sx, PCB_T + 0.292, z);
    b.box(0.012, 0.003, 0.08, plastic("#28323a"), sx, PCB_T + 0.292, z);
    b.box(0.13, 0.015, 0.17, metal("#a6b1ac"), sx, PCB_T + 0.045, z + 0.06);
    b.box(0.115, 0.11, 0.009, plastic("#162a2e"), sx, PCB_T + 0.05, z + 0.165);
  }
}
function legsDown(b: B, def: PartDef, from: number) {
  // metal leads from the body's front-bottom out to each pin
  const lm = metal("#d0d4d8");
  def.pins.forEach((_, i) => {
    const [x, y, z] = pinLocal(def, i);
    const a = new THREE.Vector3(x * 0.6, Math.max(from, 0.05), -0.03);
    const c = new THREE.Vector3(x, y, z);
    const len = a.distanceTo(c);
    const m = b.add(new THREE.CylinderGeometry(0.02, 0.02, len, 6), lm, [
      (a.x + c.x) / 2,
      (a.y + c.y) / 2,
      (a.z + c.z) / 2,
    ]);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(a).normalize());
  });
}

// ---------------------------------------------------------------- builders
function microcontroller(b: B, def: PartDef) {
  const { w, d, id } = def;
  if (id === "arduino-nano" || id === "arduino-mega") {
    arduinoReferenceBoard(b, def);
    return;
  }
  if (id === "arduino-uno") {
    arduinoUno(b, def);
    return;
  }
  if (id === "raspberry-pi-4") {
    raspberryPi(b, def);
    return;
  }
  if (id === "esp32" || id === "esp8266") {
    espDevelopmentBoard(b, def);
    return;
  }
  const color = id.startsWith("arduino")
    ? "#087e95"
    : id === "raspberry-pi-4"
      ? "#23854c"
      : "#1c1f24";
  pcb(b, w, d, color);
  headers(b, def);
  if (id === "arduino-uno" || id === "arduino-mega") {
    usbPort(b, -w / 2 + 0.3, -0.35, 0.65, 0.5, 0.42);
    b.box(0.55, 0.42, 0.35, plastic("#121212"), -w / 2 + 0.32, PCB_T, 0.45); // barrel jack
    b.cylX(0.1, 0.1, std("#000"), -w / 2 + 0.03, PCB_T + 0.22, 0.45);
    chip(b, id === "arduino-mega" ? 0.9 : 1.6, id === "arduino-mega" ? 0.9 : 0.36, 0.5, 0.25); // ATmega
    chip(b, 0.35, 0.35, -0.55, -0.4); // USB chip
    b.box(0.3, 0.1, 0.12, metal("#d8dde2"), -0.2, PCB_T, 0.15); // crystal
    b.box(0.2, 0.08, 0.2, plastic("#e6e6e6"), -w / 2 + 0.95, PCB_T, -0.75); // reset btn
    b.cyl(0.06, 0.04, plastic("#d33"), -w / 2 + 0.95, PCB_T + 0.08, -0.75, 12);
    for (let i = 0; i < 6; i++) smd(b, -0.9 + i * 0.12, 0.65);
    b.cyl(0.11, 0.24, std("#2b2b2b"), -0.95, PCB_T, 0.6, 16); // capacitors
    b.cyl(0.11, 0.24, std("#2b2b2b"), -0.95, PCB_T, 0.95, 16);
  } else if (id === "arduino-nano") {
    usbPort(b, -w / 2 + 0.2, 0, 0.35, 0.3, 0.18);
    chip(b, 0.35, 0.35, 0.3, 0, true);
    b.box(0.14, 0.08, 0.14, plastic("#eee"), -0.3, PCB_T, 0);
    marking(b, "NANO", 0.45, 0.13, 0.88, PCB_T + 0.006, 0);
  } else if (id === "esp32" || id === "esp8266") {
    b.box(1.1, 0.12, 0.7, metal("#c9ced3"), 0.45, PCB_T, 0); // RF shield
    b.box(0.5, 0.02, 0.7, std("#1d3b2c"), w / 2 - 0.27, PCB_T + 0.04, 0); // antenna board
    for (let i = 0; i < 4; i++)
      b.box(0.03, 0.005, 0.5, metal("#d4b45a"), w / 2 - 0.45 + i * 0.1, PCB_T + 0.06, 0);
    usbPort(b, -w / 2 + 0.18, 0, 0.3, 0.32, 0.15);
    b.box(0.14, 0.08, 0.14, plastic("#eee"), -w / 2 + 0.45, PCB_T, 0.18);
    b.box(0.14, 0.08, 0.14, plastic("#eee"), -w / 2 + 0.45, PCB_T, -0.18);
    marking(
      b,
      id === "esp32" ? "ESP-WROOM-32" : "ESP8266",
      0.85,
      0.17,
      0.4,
      PCB_T + 0.123,
      0,
      "#536067",
    );
  }
}

function detailedDevelopmentBoard(b: B, def: PartDef) {
  const spec =
    def.id === "arduino-nano"
      ? { w: 43.18, h: 17.78, build: buildNanoDetail }
      : def.id === "arduino-mega"
        ? { w: 101.6, h: 53.34, build: buildMegaDetail }
        : def.id === "esp32"
          ? { w: 51.5, h: 28.3, build: buildEsp32Detail }
          : { w: 48.3, h: 25.8, build: buildNodeDetail };
  const female = def.id === "arduino-mega";
  const anchors = def.pins.map((pin, i) => {
    const [x, , z] = pinLocal(def, i);
    return {
      x: (z / def.d + 0.5) * spec.w,
      y: (x / def.w + 0.5) * spec.h,
      name: pin.label ?? pin.name,
      female,
    };
  });
  const { group } = spec.build(anchors);
  const heightScale = Math.min(def.d / spec.w, def.w / spec.h);
  group.scale.set(def.d / spec.w, heightScale, def.w / spec.h);
  group.rotation.y = -Math.PI / 2;
  group.position.y = PCB_T;
  group.traverse((o) => {
    o.raycast = () => {};
  });
  b.g.add(group);
  b.g.userData["pinHeights"] = def.pins.map(() => PCB_T + (female ? 8.5 : 1.3) * heightScale);
}
function arduinoReferenceBoard(b: B, def: PartDef) {
  detailedDevelopmentBoard(b, def);
}

function humidityModule(b: B, def: PartDef) {
  const white = def.id === "dht22";
  pcb(b, def.w, def.d, "#181c1e", true, [[0, def.d / 2 - 0.34]]);
  const housingW = def.w * 0.8;
  const housingD = white ? 1.1 : 0.9;
  const z = -def.d / 2 + housingD / 2 + 0.08;
  const material = plastic(white ? "#eeeae3" : "#48acd4");
  b.box(housingW, 0.08, housingD, material, 0, PCB_T, z);
  const roof = PCB_T + 0.4;
  // Open grille built from ribs: light and shadow pass through real apertures.
  for (const x of [-housingW / 2, housingW / 2])
    b.box(0.06, 0.34, housingD, material, x, PCB_T + 0.08, z);
  for (let row = 0; row < 6; row++) {
    const rz = z - housingD / 2 + (row * housingD) / 5;
    b.box(housingW, 0.045, 0.045, material, 0, roof, rz);
    for (const x of [-housingW / 2, housingW / 2])
      b.box(0.075, 0.29, 0.045, material, x, PCB_T + 0.08, rz);
  }
  for (let col = 0; col < 5; col++)
    b.box(0.04, 0.045, housingD, material, -housingW / 2 + (col * housingW) / 4, roof, z);
  const labelStart = b.g.children.length;
  printSurface(b, housingW * 0.82, 0.2, 0, roof + 0.047, z - housingD * 0.24, (ctx) => {
    ctx.fillStyle = white ? "#e8e8e0" : "#47a7d2";
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = white ? "#6f716c" : "#e5f2f1";
    ctx.textAlign = "center";
    ctx.font = "bold 65px Arial";
    ctx.fillText(white ? "AM2302" : "DHT11", 256, 145);
  });
  for (const x of [-housingW * 0.33, housingW * 0.33])
    smd(b, x, z + housingD / 2 + 0.17, "#b79f77");
  // Four sensor leads soldered onto the breakout, and three external contacts.
  for (let i = 0; i < 4; i++)
    b.cylZ(0.017, 0.19, metal(), (i - 1.5) * 0.14, PCB_T + 0.04, z + housingD / 2 + 0.07, 8);
  const holeZ = def.d / 2 - 0.34;
  b.add(
    new THREE.TorusGeometry(0.1, 0.027, 8, 24),
    metal(),
    [0, PCB_T + 0.006, holeZ],
    [Math.PI / 2, 0, 0],
  );

  def.pins.forEach((pin, i) => {
    const [x, y, pinZ] = pinLocal(def, i);
    b.box(0.17, 0.09, 0.16, plastic("#111517"), x, PCB_T, def.d / 2 - 0.05);
    b.cylZ(0.022, 0.3, metal("#d1be83"), x, y, pinZ - 0.05, 8);
    marking(
      b,
      pin.name === "VCC" ? "+" : pin.name === "GND" ? "-" : "OUT",
      0.18,
      0.08,
      x,
      PCB_T + 0.004,
      def.d / 2 - 0.18,
      "#eeeeec",
      135,
    );
  });
}

/** Reference-oriented ESP development boards: antenna up, USB down. */
function espDevelopmentBoard(b: B, def: PartDef) {
  detailedDevelopmentBoard(b, def);
}

/** Portrait layout of the supplied Pi 3 B+ reference; J8 is on the right. */
function raspberryPi(b: B, def: PartDef) {
  const anchors = def.pins.map((pin, i) => {
    const [x, , z] = pinLocal(def, i);
    return {
      x: (z / def.d + 0.5) * 85,
      y: (x / def.w + 0.5) * 56,
      name: pin.label ?? pin.name,
      female: false,
      maleUp: true,
    };
  });
  const { group } = buildPi3Detail(anchors);
  const heightScale = Math.min(def.d / 85, def.w / 56);
  group.scale.set(def.d / 85, heightScale, def.w / 56);
  group.rotation.y = -Math.PI / 2;
  group.position.y = PCB_T;
  group.traverse((o) => {
    o.raycast = () => {};
  });
  b.g.add(group);
  b.g.userData["pinHeights"] = def.pins.map(() => PCB_T + 8.64 * heightScale);
}

/** Reference-detail Uno, scaled into our existing footprint without changing circuit anchors. */
function arduinoUno(b: B, def: PartDef) {
  const anchors = def.pins.map((pin, i) => {
    const [x, , z] = pinLocal(def, i);
    return { x: (x / def.w + 0.5) * 68.58, y: (0.5 - z / def.d) * 53.34, name: pin.name };
  });
  const { group } = buildUnoDetail(anchors);
  group.scale.set(def.w / 68.58, def.w / 68.58, def.d / 53.34);
  group.position.y = PCB_T;
  group.traverse((obj) => {
    obj.raycast = () => {};
  });
  b.g.add(group);
  // Saved wires reference pin indices; only their visible socket height changes.
  b.g.userData["pinHeights"] = def.pins.map(() => PCB_T + (8.5 * def.w) / 68.58);
}

function power(b: B, def: PartDef) {
  const { w, d, id } = def;
  switch (id) {
    case "battery-9v": {
      b.box(w, d * 0.9, 0.95 * d, std("#2a2d34"), 0, 0, -0.02);
      b.box(w * 0.6, 0.01, d * 0.88, std("#d9a400"), -0.1, d * 0.9, -0.02);
      b.box(w * 0.98, d * 0.9 * 0.4, d * 0.96, std("#d9a400", { roughness: 0.4 }), 0, 0, -0.02);
      b.cyl(0.12, 0.08, metal(), -0.3, d * 0.9, -0.15, 6);
      b.cyl(0.1, 0.1, metal(), 0.3, d * 0.9, -0.15, 20);
      legsDown(b, def, d * 0.9);
      break;
    }
    case "battery-aa4": {
      b.box(w, 0.12, d, plastic("#151515"));
      for (let i = 0; i < 4; i++) {
        b.cylX(
          0.11,
          w * 0.85,
          std(i % 2 ? "#c46a00" : "#222", { metalness: 0.3, roughness: 0.35 }),
          0,
          0.23,
          -d / 2 + 0.17 + i * 0.22,
        );
      }
      legsDown(b, def, 0.12);
      break;
    }
    case "battery-18650": {
      b.cylX(0.28, w * 0.9, std("#2f9e5b", { roughness: 0.3, metalness: 0.2 }), 0, 0.28, -0.05);
      b.cylX(0.1, 0.06, metal(), w * 0.47, 0.28, -0.05);
      b.box(w * 0.3, 0.004, 0.2, std("#fff"), -0.2, 0.56, -0.05);
      legsDown(b, def, 0.28);
      break;
    }
    case "lm7805": {
      b.box(w * 0.85, 0.12, 0.08, metal("#bfc4c9"), 0, 0.15, -0.12); // tab
      b.box(w * 0.85, 0.45, 0.12, plastic("#111"), 0, 0.15, 0);
      b.add(
        new THREE.CylinderGeometry(0.07, 0.07, 0.1, 16),
        std("#333"),
        [0, 0.8, -0.12],
        [Math.PI / 2, 0, 0],
      );
      b.box(w * 0.85, 0.3, 0.06, metal("#bfc4c9"), 0, 0.6, -0.12);
      legsDown(b, def, 0.15);
      break;
    }
    default: {
      // modules: usb power, breadboard supply, AMS1117
      const col = id === "bb-power" ? "#1e3a8a" : id === "ams1117" ? "#1f6d3a" : "#0d3b66";
      pcb(b, w, d, col);
      headers(b, def);
      if (id === "usb-power") usbPort(b, -w / 2 + 0.3, -0.1, 0.55, 0.5, 0.26);
      if (id === "bb-power") {
        b.box(0.45, 0.4, 0.35, plastic("#111"), -w / 2 + 0.3, PCB_T, -0.15);
        b.box(0.25, 0.2, 0.18, plastic("#2c2c2c"), 0.2, PCB_T, -0.2);
        b.box(0.08, 0.12, 0.05, plastic("#fff"), 0.2, PCB_T + 0.2, -0.2);
        b.cyl(0.04, 0.06, glass("#ff3030", 0.9), 0.55, PCB_T, -0.25, 10);
      }
      if (id === "ams1117") chip(b, 0.35, 0.25, 0, -0.1, false);
      smd(b, 0.4, -0.25);
      smd(b, -0.3, -0.25, "#222");
    }
  }
}

function referenceSensor(b: B, def: PartDef) {
  const { id, w, d } = def;
  const pir = id === "pir",
    imu = id === "mpu6050",
    pressure = id === "bmp280";
  const mounts: [number, number][] = pir
    ? [
        [-0.52, -0.48],
        [0.52, -0.48],
      ]
    : imu
      ? [
          [0.36, -0.58],
          [0.36, 0.58],
        ]
      : pressure
        ? [
            [0.32, -0.32],
            [0.32, 0.32],
          ]
        : [[id === "flame" ? -0.55 : 0.55, 0]];
  pcb(b, w, d, def.color, true, mounts);
  def.pins.forEach((pin, i) => {
    const [x, y, z] = pinLocal(def, i);
    b.add(
      new THREE.TorusGeometry(0.047, 0.012, 6, 16),
      metal("#d6bd7a"),
      [Math.max(-w / 2 + 0.08, Math.min(w / 2 - 0.08, x)), PCB_T + 0.005, z],
      [Math.PI / 2, 0, 0],
    );
    if (imu || pressure) {
      b.box(0.12, 0.1, 0.15, plastic("#16191c"), x, PCB_T, z);
      b.box(0.026, 0.2, 0.026, metal("#d8c17f"), x, 0.1, z);
      marking(b, pin.name, 0.27, 0.09, x + 0.25, PCB_T + 0.005, z, "#f3f4ed", 135);
    } else {
      const axisX = id !== "pir";
      b.box(
        axisX ? 0.12 : 0.16,
        0.09,
        axisX ? 0.16 : 0.12,
        plastic("#16191c"),
        axisX ? Math.sign(x) * (w / 2 - 0.04) : x,
        PCB_T,
        axisX ? z : d / 2 - 0.03,
      );
      if (axisX) b.cylX(0.018, 0.3, metal("#d8c17f"), x, y, z, 8);
      else b.cylZ(0.018, 0.3, metal("#d8c17f"), x, y, z, 8);
      marking(
        b,
        pin.name,
        0.22,
        0.085,
        axisX ? Math.sign(x) * (w / 2 - 0.22) : x,
        PCB_T + 0.006,
        axisX ? z : d / 2 - 0.18,
        "#eff3ef",
        135,
      );
    }
  });
  if (pir) {
    b.cyl(0.48, 0.07, plastic("#f2f1e9"), 0, PCB_T, -0.08, 48);
    b.add(
      new THREE.SphereGeometry(0.47, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      std("#f2f3ed", { flatShading: true, roughness: 0.68 }),
      [0, 0.13, -0.08],
    );
    for (let band = 1; band < 7; band++) {
      const angle = (band * Math.PI) / 14;
      b.add(
        new THREE.TorusGeometry(Math.sin(angle) * 0.47, 0.0035, 4, 48),
        plastic("#dce0d9"),
        [0, 0.13 + Math.cos(angle) * 0.47, -0.08],
        [Math.PI / 2, 0, 0],
      );
    }
    for (const x of [-0.28, 0.28]) {
      b.box(0.22, 0.14, 0.22, plastic("#e99026"), x, PCB_T, 0.43);
      b.cyl(0.075, 0.014, metal(), x, 0.2, 0.43, 16);
      b.box(0.11, 0.007, 0.017, plastic("#4d5355"), x, 0.214, 0.43);
    }
    for (const x of [-0.52, 0.52]) b.cyl(0.07, 0.25, plastic("#182320"), x, PCB_T, 0.19, 16);
    marking(b, "HC-SR501", 0.65, 0.11, 0, PCB_T + 0.005, -0.51);
    return;
  }
  if (imu || pressure) {
    if (imu)
      b.package("qfn", 0.32, 0.085, 0.32, 0.08, PCB_T, 0, 0, {
        size: 4,
        pins: 6,
        pitch: 0.5,
        text: ["MPU6050"],
      });
    else {
      b.box(0.22, 0.075, 0.2, metal("#bfc2bd"), 0.08, PCB_T, 0);
      for (const side of [-1, 1])
        for (let i = 0; i < 4; i++)
          b.box(0.036, 0.012, 0.025, metal("#c8b777"), 0.005 + i * 0.05, 0.065, side * 0.112);
    }
    if (pressure) {
      b.cyl(0.018, 0.005, plastic("#303739"), 0.08, 0.135, -0.03, 12);
      marking(b, "BMP280", 0.54, 0.12, 0.04, 0.067, 0.29);
    } else {
      marking(b, "MPU-6050", 0.63, 0.12, 0.12, 0.067, 0.46);
      marking(b, "X →  Y ↑", 0.5, 0.14, 0.12, 0.067, 0.62);
    }
    for (const z of [-0.39, -0.22, 0.22, 0.36]) {
      smd(b, 0.05, z, "#b49b59");
      smd(b, 0.25, z, "#32363a");
    }
    chip(b, 0.15, 0.12, 0.07, -0.48, true);
    return;
  }
  // LM393 comparator boards: horizontal optical heads, adjustment and status LEDs.
  const flame = id === "flame",
    headX = flame ? w / 2 + 0.23 : -w / 2 - 0.23;
  for (const z of flame ? [0] : [-0.18, 0.18]) {
    const clear = !flame && z > 0;
    b.cylX(0.09, 0.3, clear ? glass("#edf0ee", 0.65) : plastic("#25282a"), headX, 0.16, z, 24);
    b.add(
      new THREE.SphereGeometry(0.09, 20, 12),
      clear ? glass("#edf0ee", 0.65) : plastic("#25282a"),
      [headX + (flame ? 0.15 : -0.15), 0.16, z],
    );
    for (const offset of [-0.045, 0.045])
      b.cylX(0.012, 0.23, metal(), headX + (flame ? -0.2 : 0.2), 0.16, z + offset, 6);
  }
  chip(b, 0.24, 0.3, 0, -0.12, true);
  b.box(0.3, 0.18, 0.27, plastic("#267eaf"), 0.05, PCB_T, 0.23);
  b.cyl(0.11, 0.015, metal("#ccd2d0"), 0.05, 0.24, 0.23, 20);
  b.box(0.16, 0.008, 0.024, plastic("#424f53"), 0.05, 0.255, 0.23);
  b.box(0.024, 0.008, 0.16, plastic("#424f53"), 0.05, 0.255, 0.23);
  for (const z of [-0.27, 0.27]) {
    b.box(
      0.09,
      0.03,
      0.07,
      std("#e7e659", { emissive: "#7e8b21", emissiveIntensity: 0.25 }),
      flame ? -0.55 : 0.55,
      PCB_T,
      z,
    );
    marking(b, z < 0 ? "D0" : "PWR", 0.22, 0.075, flame ? -0.55 : 0.55, 0.067, z + 0.08);
  }
  for (const z of [-0.24, -0.08, 0.08, 0.24]) smd(b, flame ? 0.52 : -0.52, z, "#b8aa8d");
}

function environmentSensor(b: B, def: PartDef) {
  const { id, w, d } = def;
  const soil = id === "soil",
    water = id === "water-level",
    gas = id === "mq2";
  const cx = soil ? -0.67 : 0;
  if (water) {
    // Narrow neck and long exposed sensing comb, as on the red reference PCB.
    const shape = new THREE.Shape();
    shape.moveTo(-0.5, -1.4);
    shape.lineTo(0.5, -1.4);
    shape.lineTo(0.5, -0.95);
    shape.lineTo(0.35, -0.78);
    shape.lineTo(0.35, -0.53);
    shape.lineTo(0.5, -0.36);
    shape.lineTo(0.5, 1.4);
    shape.lineTo(-0.5, 1.4);
    shape.lineTo(-0.5, -0.36);
    shape.lineTo(-0.35, -0.53);
    shape.lineTo(-0.35, -0.78);
    shape.lineTo(-0.5, -0.95);
    shape.closePath();
    for (const x of [-0.35, 0.35]) {
      const hole = new THREE.Path();
      hole.absarc(x, -1.23, 0.085, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
    b.add(
      new THREE.ExtrudeGeometry(shape, { depth: PCB_T, bevelEnabled: false }),
      std(def.color),
      [0, 0, 0],
      [Math.PI / 2, 0, 0],
    );
    // This extrusion points downward: raise it to put its upper face at PCB_T.
    b.g.children[b.g.children.length - 1]!.position.y = PCB_T;
    for (let i = 0; i < 10; i++) {
      const x = -0.405 + i * 0.09;
      b.box(0.026, 0.004, 1.68, metal("#dfc58c"), x, 0.064, 0.48);
      b.cyl(0.033, 0.004, metal("#e0c895"), x, 0.064, -0.36, 12);
    }
    for (const x of [-0.405, 0.405]) b.box(0.026, 0.004, 0.19, metal("#dfc58c"), x, 0.064, 1.2);
    chip(b, 0.15, 0.1, 0, -0.72, true);
    for (const x of [-0.23, 0.23]) smd(b, x, -0.72, "#33383a");
    marking(b, "Water Level", 0.66, 0.12, 0, 0.068, -0.53);
  } else if (soil) {
    const controller = new B();
    pcb(controller, 0.76, 1.65, def.color, true, [[0, 0.48]]);
    controller.g.position.set(cx, 0, -0.25);
    b.g.add(controller.g);
    chip(b, 0.23, 0.32, cx - 0.13, -0.26, true);
    marking(b, "LM393", 0.19, 0.1, cx - 0.13, 0.155, -0.26, "#aab3ac", 32);
    printSurface(b, 0.7, 1.5, cx, 0.061, -0.25, (ctx) => {
      ctx.strokeStyle = "#259e9e";
      ctx.lineWidth = 3;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.moveTo(42 + i * 62, 240);
        ctx.lineTo(42 + i * 62, 190);
        ctx.lineTo(65 + i * 60, 165);
        ctx.lineTo(65 + i * 60, 28);
        ctx.stroke();
      }
      ctx.strokeStyle = "#dde8d9";
      ctx.lineWidth = 2;
      ctx.strokeRect(140, 83, 210, 80);
    });

    for (const z of [-0.89, -0.68]) for (const x of [-0.22, 0, 0.22]) smd(b, cx + x, z, "#b6b09e");
    // Separate fork board with an open gap and tapered tips.
    const fork = new THREE.Shape();
    fork.moveTo(0.22, 1.15);
    fork.lineTo(0.99, 1.15);
    fork.lineTo(0.99, -0.98);
    fork.lineTo(0.89, -1.2);
    fork.lineTo(0.78, -0.98);
    fork.lineTo(0.78, 0.46);
    fork.quadraticCurveTo(0.61, 0.67, 0.44, 0.46);
    fork.lineTo(0.44, -0.98);
    fork.lineTo(0.33, -1.2);
    fork.lineTo(0.22, -0.98);
    fork.closePath();
    for (const x of [0.32, 0.89]) {
      const hole = new THREE.Path();
      hole.absarc(x, 0.96, 0.045, 0, Math.PI * 2, true);
      fork.holes.push(hole);
    }
    b.add(
      new THREE.ExtrudeGeometry(fork, { depth: PCB_T, bevelEnabled: false }),
      std("#252b2c"),
      [0, PCB_T, 0],
      [Math.PI / 2, 0, 0],
    );
    for (const x of [0.33, 0.89]) {
      b.box(0.16, 0.005, 1.63, metal("#cbd0cc"), x, 0.064, -0.2);
      for (let j = 0; j < 8; j++)
        b.cyl(0.025, 0.006, metal("#e6e8df"), x, 0.07, -0.92 + j * 0.19, 12);
      b.cylZ(0.018, 0.23, metal(), x, 0.14, 1.24, 8);
    }
    marking(b, "SOIL", 0.48, 0.15, 0.61, 0.068, 0.77);
    for (const x of [-0.1, 0.1]) {
      b.box(0.14, 0.09, 0.14, plastic("#14191b"), cx + x, PCB_T, -1.01);
      b.cylZ(0.018, 0.27, metal(), cx + x, 0.14, -1.16, 8);
    }
    for (const [i, x] of [-0.1, 0.1].entries()) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cx + x, 0.14, -1.16),
        new THREE.Vector3(cx + x, 0.24, -1.45),
        new THREE.Vector3(-0.12 + i * 0.13, 0.3, -1.57),
        new THREE.Vector3(0.33 + i * 0.56, 0.2, -1.38),
        new THREE.Vector3(0.33 + i * 0.56, 0.14, 1.24),
      ]);
      b.add(new THREE.TubeGeometry(curve, 40, 0.022, 8, false), plastic("#262b2c"), [0, 0, 0]);
    }
  } else {
    pcb(
      b,
      w,
      d,
      def.color,
      true,
      gas
        ? [
            [-0.69, -0.36],
            [-0.69, 0.36],
            [0.67, -0.36],
            [0.67, 0.36],
          ]
        : [[0.56, 0]],
    );
    if (gas) {
      b.cyl(0.43, 0.08, plastic("#ece7dd"), -0.3, PCB_T, 0, 40);
      b.cyl(0.365, 0.39, plastic("#494d4a"), -0.3, 0.14, 0, 40);
      b.add(
        new THREE.CylinderGeometry(0.42, 0.42, 0.43, 64, 1, true),
        meshScreenMaterial(),
        [-0.3, 0.355, 0],
      );
      for (const y of [0.14, 0.565])
        b.add(
          new THREE.TorusGeometry(0.421, 0.013, 6, 64),
          metal("#c9cecb"),
          [-0.3, y, 0],
          [Math.PI / 2, 0, 0],
        );
      meshCap(b, 0.36, -0.3, 0.57, 0);
      marking(b, "GAS SENSOR", 0.25, 0.68, 0.35, 0.068, 0);
      // The comparator and sensitivity control sit on the underside of this module.
      const underside = new B();
      chip(underside, 0.23, 0.28, 0.3, 0, true);
      underside.box(0.24, 0.16, 0.24, plastic("#2187ad"), 0.25, PCB_T, -0.28);
      underside.cyl(0.075, 0.01, metal(), 0.25, 0.22, -0.28, 16);
      underside.g.rotation.x = Math.PI;
      underside.g.position.y = -0.02;
      b.g.add(underside.g);
    } else {
      chip(b, 0.24, 0.28, -0.08, 0.16, true);
      b.cylX(0.12, 0.045, plastic("#d9bd80"), -w / 2 - 0.13, 0.18, 0, 28);
      b.cylX(0.112, 0.006, std("#ad7648"), -w / 2 - 0.157, 0.18, 0, 28);
      for (const z of [-0.045, 0.045]) b.cylX(0.012, 0.2, metal(), -w / 2 + 0.01, 0.18, z, 8);
      for (const z of [-0.24, -0.08, 0.08, 0.24]) smd(b, -0.5, z, "#c0b896");
    }
  }
  if (!water && !gas) {
    const tx = soil ? cx + 0.17 : -0.06,
      tz = soil ? -0.25 : -0.2;
    b.box(0.29, 0.18, 0.27, plastic("#267eaf"), tx, PCB_T, tz);
    b.cyl(0.09, 0.015, metal(), tx, 0.24, tz, 20);
    b.box(0.14, 0.008, 0.02, plastic("#394a50"), tx, 0.255, tz);
    b.box(0.02, 0.008, 0.14, plastic("#394a50"), tx, 0.255, tz);
    for (const side of [-1, 1]) {
      const x = soil ? cx + side * 0.26 : 0.56,
        z = soil ? 0.15 : side * 0.27;
      b.box(0.085, 0.03, 0.065, std("#e5ec53"), x, PCB_T, z);
      marking(b, side < 0 ? "D0" : "PWR", 0.22, 0.075, x, 0.068, z + 0.09);
    }
  }
  def.pins.forEach((pin, i) => {
    const [x, y, z] = pinLocal(def, i);
    const axisX = gas || id === "ldr",
      bx = axisX ? w / 2 - 0.03 : x,
      bz = water ? -d / 2 + 0.04 : soil ? 0.51 : z;
    b.box(axisX ? 0.12 : 0.15, 0.09, axisX ? 0.15 : 0.12, plastic("#171b1e"), bx, PCB_T, bz);
    if (axisX) b.cylX(0.018, 0.3, metal("#d5bd80"), x, y, z, 8);
    else b.cylZ(0.018, water ? 0.3 : 0.42, metal("#d5bd80"), x, y, water ? z : z - 0.04, 8);
    marking(
      b,
      water ? ({ SIG: "S", VCC: "+", GND: "-" }[pin.name] ?? pin.name) : pin.name,
      0.2,
      0.075,
      axisX ? w / 2 - 0.23 : x,
      0.068,
      axisX ? z : water ? -1.13 : 0.4,
      "#eff4ed",
      135,
    );
  });
}

function sensor(b: B, def: PartDef) {
  const { w, d, id } = def;
  if (id === "dht11" || id === "dht22") {
    humidityModule(b, def);
    return;
  }
  if (["mq2", "water-level", "ldr", "soil"].includes(id)) {
    environmentSensor(b, def);
    return;
  }
  if (["pir", "mpu6050", "bmp280", "ir-obstacle", "flame"].includes(id)) {
    referenceSensor(b, def);
    return;
  }
  const boards: Record<string, string> = {
    "hc-sr04": "#1f4fa3",
    ldr: "#1f4fa3",
    pir: "#2a7d45",
    mq2: "#1f4fa3",
    soil: "#d1b03c",
    "ir-obstacle": "#1f4fa3",
    bmp280: "#6b2d93",
    mpu6050: "#1f4fa3",
    flame: "#1f4fa3",
    sound: "#c0392b",
  };
  if (id === "dht11" || id === "dht22") {
    const c = id === "dht11" ? "#2b8fd6" : "#f2f2f2";
    b.box(w * 0.8, d * 0.25, d * 0.9, plastic(c), 0, 0, -0.05);
    b.box(w * 0.8, d * 0.06, d * 0.9, plastic(c), 0, d * 0.25 - 0.01, -0.05);
    // grille
    const g = plastic(id === "dht11" ? "#1c6aa6" : "#d6d6d6");
    for (let row = 0; row < 5; row++)
      for (let col = 0; col < 4; col++) {
        b.box(
          w * 0.12,
          0.008,
          d * 0.065,
          g,
          (col - 1.5) * w * 0.17,
          d * 0.31,
          -0.05 + (row - 2) * d * 0.14,
        );
      }
    legsDown(b, def, 0.05);
    return;
  }
  if (id === "ds18b20") {
    b.add(
      new THREE.CylinderGeometry(0.22, 0.22, 0.4, 24, 1, false, 0, Math.PI),
      plastic("#141414"),
      [0, 0.32, -0.05],
      [0, Math.PI / 2, 0],
    );
    b.box(0.44, 0.4, 0.04, plastic("#141414"), 0, 0.12, -0.05);
    legsDown(b, def, 0.12);
    return;
  }
  if (id === "lm35") {
    // A single TO-92 moulding with a flat front and rounded back.
    const outline = new THREE.Shape();
    outline.moveTo(-0.23, -0.07);
    outline.lineTo(0.23, -0.07);
    outline.absarc(0, -0.07, 0.23, 0, Math.PI, false);
    outline.closePath();
    b.add(
      new THREE.ExtrudeGeometry(outline, {
        depth: 0.42,
        bevelEnabled: true,
        bevelSize: 0.005,
        bevelThickness: 0.005,
        bevelSegments: 2,
        curveSegments: 32,
      }),
      plastic("#1c2023"),
      [0, 0.22, 0],
      [-Math.PI / 2, 0, 0],
    );
    const labelStart = b.g.children.length;
    marking(b, "LM35", 0.35, 0.14, 0, 0.44, 0.076, "#c5cec5", 62);
    const label = b.g.children[labelStart];
    if (label) label.rotation.set(0, 0, 0);
    def.pins.forEach((_, i) => {
      const [x, y, z] = pinLocal(def, i),
        rootX = x * 0.6;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(rootX, 0.25, 0.012),
        new THREE.Vector3(rootX, 0.17, 0.012),
        new THREE.Vector3(x, 0.095, 0.17),
        new THREE.Vector3(x, y, z),
      ]);
      b.add(new THREE.TubeGeometry(curve, 18, 0.015, 6, false), metal("#c9ceca"), [0, 0, 0]);
    });
    return;
  }
  if (id === "ldr-bare") {
    b.cyl(0.28, 0.09, plastic("#bd7953"), 0, 0.16, -0.05, 40);
    b.cyl(0.275, 0.004, plastic("#d5c6b0"), 0, 0.25, -0.05, 40);
    const track = std("#a6643f");
    for (let i = 0; i < 5; i++) {
      b.box(0.36, 0.005, 0.018, track, 0, 0.252, -0.23 + i * 0.09);
      if (i < 4) b.box(0.018, 0.005, 0.09, track, i % 2 ? -0.18 : 0.18, 0.252, -0.185 + i * 0.09);
    }
    for (const x of [-0.2, 0.2]) b.cyl(0.035, 0.004, metal("#b2b1a9"), x, 0.255, -0.05, 16);
    legsDown(b, def, 0.18);
    return;
  }
  if (id === "potentiometer") {
    b.cyl(0.34, 0.2, metal("#c4b174"), 0, 0.06, -0.08, 40);
    b.cyl(0.32, 0.04, plastic("#89502a"), 0, 0.02, -0.08, 32);
    b.cyl(0.14, 0.1, metal("#cfd3d6"), 0, 0.26, -0.08, 28);
    b.cyl(0.23, 0.045, metal("#b6bdc0"), 0, 0.28, -0.08, 6);
    b.box(0.62, 0.04, 0.18, plastic("#985630"), 0, 0.08, 0.22);
    for (const x of [-0.25, 0, 0.25])
      b.add(
        new THREE.TorusGeometry(0.047, 0.014, 6, 20),
        metal("#c4c7c3"),
        [x, 0.126, 0.22],
        [Math.PI / 2, 0, 0],
      );
    const knobStart = b.g.children.length;
    b.cyl(0.09, 0.28, metal("#d8dce0"), 0, 0.36, -0.08, 24);
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8;
      b.cyl(
        0.009,
        0.24,
        metal("#7b8488"),
        Math.cos(angle) * 0.093,
        0.39,
        -0.08 + Math.sin(angle) * 0.093,
        6,
      );
    }
    for (let i = 0; i < 5; i++)
      b.add(
        new THREE.TorusGeometry(0.135, 0.008, 6, 32),
        metal("#818a8e"),
        [0, 0.26 + i * 0.018, -0.08],
        [Math.PI / 2, 0, 0],
      );
    b.box(0.12, 0.004, 0.015, plastic("#4b545a"), 0, 0.64, -0.08);
    const knobParts = b.g.children.slice(knobStart),
      knob = new THREE.Group();
    knob.name = "demo-knob";
    knob.position.set(0, 0.36, -0.08);
    b.g.add(knob);
    b.g.updateMatrixWorld(true);
    knobParts.forEach((mesh) => knob.attach(mesh));
    legsDown(b, def, 0.05);
    return;
  }
  pcb(b, w, d, boards[id] ?? "#1f4fa3");
  if (id !== "hc-sr04") headers(b, def, PCB_T + 0.1);
  switch (id) {
    case "hc-sr04": {
      for (const sx of [-1, 1]) {
        b.cyl(0.4, 0.38, metal("#d7dadd"), sx * 0.57, PCB_T, -0.03, 40);
        meshCap(b, 0.34, sx * 0.57, PCB_T + 0.38, -0.03);
      }
      b.package("crystal", 0.46, 0.1, 0.17, 0, PCB_T, -0.32, 0, { text: "4.000" });
      const back = new B();
      chip(back, 0.38, 0.24, 0, 0, true);
      chip(back, 0.24, 0.18, 0.54, 0, true);
      for (let i = 0; i < 7; i++) smd(back, -0.55 + i * 0.16, 0.3, i % 2 ? "#a69471" : "#252a2c");
      back.g.rotation.x = Math.PI;
      back.g.position.y = -0.018;
      b.g.add(back.g);
      chip(b, 0.25, 0.18, 0, 0.05);
      marking(b, "HC-SR04", 0.64, 0.13, 0, PCB_T + 0.006, 0.32);
      def.pins.forEach((pin, i) => {
        const [x, y, z] = pinLocal(def, i);
        b.box(0.15, 0.08, 0.15, plastic("#12171b"), x, PCB_T, d / 2 - 0.03);
        b.cylZ(0.02, 0.3, metal("#cbbb7e"), x, y, z - 0.05, 8);
        marking(b, pin.name, 0.18, 0.07, x, PCB_T + 0.004, d / 2 - 0.14, "#eeeeec", 135);
      });
      break;
    }
    case "pir":
      b.add(
        new THREE.SphereGeometry(0.42, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        std("#f7f7f2", { flatShading: true, roughness: 0.65 }),
        [0, PCB_T + 0.05, -0.05],
      );
      b.cyl(0.44, 0.05, plastic("#f0f0ea"), 0, PCB_T, -0.05, 32);
      break;
    case "mq2":
      b.cyl(
        0.38,
        0.35,
        std("#9aa0a6", { metalness: 0.6, roughness: 0.6, wireframe: false }),
        0,
        PCB_T,
        -0.05,
        32,
      );
      b.cyl(0.39, 0.06, std("#b5651d", { roughness: 0.7 }), 0, PCB_T, -0.05, 32);
      meshCap(b, 0.3, 0, PCB_T + 0.35, -0.05);
      break;
    case "ldr":
      b.cyl(0.13, 0.08, std("#b3352f", { roughness: 0.3 }), -0.35, PCB_T + 0.15, -0.15, 20);
      legsDown(b, { ...def, pins: [] }, 0);
      b.cyl(0.02, 0.15, metal(), -0.4, PCB_T, -0.15, 6);
      b.cyl(0.02, 0.15, metal(), -0.3, PCB_T, -0.15, 6);
      b.box(0.3, 0.32, 0.3, plastic("#2a5fc2"), 0.2, PCB_T, -0.1); // trimmer
      b.cyl(0.06, 0.03, metal("#ddd"), 0.2, PCB_T + 0.32, -0.1, 12);
      chip(b, 0.3, 0.2, 0.25, 0.2);
      break;
    case "flame":
    case "ir-obstacle":
      b.cyl(
        0.1,
        0.25,
        glass(id === "flame" ? "#222" : "#e8e8ff", 0.9),
        -0.5,
        PCB_T + 0.1,
        -0.1,
        16,
      );
      if (id === "ir-obstacle") b.cyl(0.1, 0.25, std("#111"), -0.25, PCB_T + 0.1, -0.1, 16);
      b.box(0.3, 0.32, 0.3, plastic("#2a5fc2"), 0.3, PCB_T, -0.1);
      chip(b, 0.3, 0.2, 0.2, 0.2);
      break;
    case "sound":
      b.cyl(0.28, 0.3, std("#2a2a2a", { metalness: 0.4 }), -0.35, PCB_T, -0.05, 28);
      b.cyl(0.24, 0.005, std("#111", { roughness: 1 }), -0.35, PCB_T + 0.3, -0.05, 28);
      b.box(0.3, 0.32, 0.3, plastic("#2a5fc2"), 0.3, PCB_T, -0.1);
      break;
    case "soil":
      for (const sx of [-1, 1])
        b.box(
          0.25,
          0.02,
          1.4,
          std("#d4b45a", { metalness: 0.6, roughness: 0.3 }),
          sx * 0.35,
          0,
          -d / 2 - 0.65,
        );
      chip(b, 0.3, 0.2, 0, -0.1);
      break;
    case "water-level":
      for (let i = 0; i < 6; i++)
        b.box(0.055, 0.004, d * 0.62, metal("#d8aa4a"), -0.45 + i * 0.18, PCB_T, -0.28);
      b.box(w * 0.85, 0.03, 0.11, plastic("#1e2f36"), 0, PCB_T, -d / 2 + 0.18);
      break;
    default:
      // bmp280 / mpu6050
      chip(
        b,
        id === "mpu6050" ? 0.28 : 0.2,
        id === "mpu6050" ? 0.28 : 0.2,
        0,
        -0.1,
        false,
        id === "bmp280" ? "#c0c4c8" : "#1a1a1a",
      );
      smd(b, 0.3, -0.25);
      smd(b, -0.3, -0.25, "#222");
      b.cyl(0.04, 0.03, glass("#30ff60", 0.95), 0.35, PCB_T, 0.05, 10);
  }
}

function leadBetween(b: B, from: V3, to: V3, color: string, radius = 0.025) {
  const a = new THREE.Vector3(...from),
    c = new THREE.Vector3(...to),
    delta = c.clone().sub(a);
  const mesh = b.add(
    new THREE.CylinderGeometry(radius, radius, delta.length(), 10),
    plastic(color),
    a.clone().add(c).multiplyScalar(0.5).toArray() as V3,
  );
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
}

function referenceActuator(b: B, def: PartDef) {
  const { id, w, d } = def;
  if (id.startsWith("relay")) {
    const count = id === "relay-8" ? 8 : id === "relay-2" ? 2 : 1;
    pcb(b, w, d, def.color);
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * 0.7;
      b.box(0.64, 0.55, 0.64, plastic("#176bc1"), x, PCB_T, -0.03);
      marking(b, "SONGLE", 0.54, 0.14, x, 0.612, -0.18);
      marking(b, "SRD-05VDC-SL-C", 0.56, 0.14, x, 0.614, -0.02);
      marking(b, "10A 250VAC", 0.5, 0.1, x, 0.615, 0.13);
      for (const z of [-0.355, 0.295]) b.box(0.62, 0.012, 0.008, plastic("#14528e"), x, 0.11, z);
      for (const dx of [-0.31, 0.31])
        b.box(0.008, 0.012, 0.62, plastic("#14528e"), x + dx, 0.11, -0.03);
      terminal(b, 3, x, -d / 2 + 0.16, "#238bc0");
      chip(b, 0.18, 0.12, x, d / 2 - 0.45, true);
      b.box(
        0.1,
        0.04,
        0.06,
        std("#ed342d", { emissive: "#df2418", emissiveIntensity: 0.15 }),
        x - 0.22,
        PCB_T,
        d / 2 - 0.4,
      );
      smd(b, x + 0.23, d / 2 - 0.4, "#282b2e");
      if (count > 1) b.box(0.18, 0.07, 0.13, plastic("#292b2d"), x, PCB_T, d / 2 - 0.65);
    }
    def.pins.forEach((pin, i) => {
      if (/^(NC|COM|NO)/.test(pin.name)) return;
      const [x, y, z] = pinLocal(def, i);
      b.box(0.12, 0.12, 0.12, plastic("#15191b"), x, PCB_T, z);
      b.box(0.025, 0.12, 0.025, metal("#cfb877"), x, y - 0.06, z);
      marking(b, pin.name, 0.15, 0.07, x, 0.068, z - 0.14, "#f1f2e8", 135);
    });
    return;
  }
  if (id === "sg90" || id === "mg995") {
    const micro = id === "sg90",
      color = micro ? "#163b8e" : "#292c2f",
      height = micro ? 0.83 : 1.03;
    b.box(
      w * 0.82,
      height,
      d * 0.82,
      micro
        ? new THREE.MeshPhysicalMaterial({
            color: "#154c9c",
            roughness: 0.24,
            metalness: 0,
            transmission: 0.12,
            thickness: 0.08,
          })
        : plastic(color),
    );
    for (const x of [-w * 0.29, w * 0.29])
      for (const z of [-d * 0.25, d * 0.25]) {
        b.cyl(0.028, 0.008, metal("#a6aeb0"), x, -0.008, z, 14);
      }
    const labelStart = b.g.children.length;
    printSurface(b, w * 0.65, height * 0.47, 0, height * 0.5, d * 0.412, (ctx) => {
      ctx.fillStyle = micro ? "#112b4b" : "#282a2c";
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = "#eee7c8";
      ctx.textAlign = "center";
      ctx.font = "bold 38px Arial";
      ctx.fillText(micro ? "MICRO SERVO" : "METAL GEAR SERVO", 256, 65);
      ctx.font = "bold 85px Arial";
      ctx.fillText(micro ? "SG90" : "MG995", 256, 165);
    });
    const label = b.g.children[labelStart];
    if (label) label.rotation.set(0, 0, 0);
    b.box(w * 0.86, 0.16, d * 0.86, plastic(color), 0, height, 0);
    for (const side of [-1, 1]) {
      b.box(0.22, 0.09, d * 0.64, plastic(color), side * w * 0.48, height * 0.64, 0);
      b.cyl(0.045, 0.005, metal("#303b45"), side * w * 0.49, height * 0.64 + 0.09, 0, 16);
    }
    for (const x of [-w * 0.29, w * 0.29])
      for (const z of [-d * 0.25, d * 0.25]) {
        b.cyl(0.034, 0.008, metal("#b9c0c3"), x, height + 0.162, z, 16);
        b.box(0.045, 0.002, 0.007, plastic("#333a40"), x, height + 0.171, z);
      }
    for (const z of [-d * 0.415, d * 0.415])
      b.box(w * 0.8, 0.012, 0.008, plastic("#111820"), 0, height * 0.18, z);
    const shaftX = -w * 0.19;
    b.cyl(d * 0.24, 0.17, plastic(color), shaftX, height + 0.16, 0, 32);
    b.cyl(0.09, 0.1, metal(micro ? "#deded5" : "#b89541"), shaftX, height + 0.29, 0, 24);
    const hornStart = b.g.children.length;
    b.box(micro ? 0.95 : 1.05, 0.035, 0.13, plastic("#e4e5df"), shaftX, height + 0.38, 0);
    if (!micro) b.box(0.13, 0.035, 0.65, plastic("#e4e5df"), shaftX, height + 0.38, 0);
    b.cyl(0.07, 0.025, metal(), shaftX, height + 0.415, 0, 20);
    for (const offset of [-0.38, -0.25, 0.25, 0.38])
      b.cyl(0.022, 0.004, plastic("#5b6469"), shaftX + offset, height + 0.417, 0, 12);
    const hornParts = b.g.children.slice(hornStart),
      horn = new THREE.Group();
    horn.name = "demo-servo-horn";
    horn.position.set(shaftX, height + 0.38, 0);
    b.g.add(horn);
    b.g.updateMatrixWorld(true);
    hornParts.forEach((mesh) => horn.attach(mesh));
    marking(
      b,
      micro ? "SG90" : "MG995",
      w * 0.58,
      d * 0.47,
      0,
      height + 0.162,
      0.13,
      "#d5c267",
      115,
    );
    def.pins.forEach((pin, i) => {
      const [x, y, z] = pinLocal(def, i),
        color = pin.name === "VCC" ? "#e63728" : pin.name === "GND" ? "#713c24" : "#ef8d26";
      leadBetween(b, [-w * 0.4, 0.2, z], [x + 0.12, y, z], color, 0.023);
      b.box(0.15, 0.09, 0.12, plastic("#16191c"), x, 0.1, z);
      b.cylX(0.018, 0.09, metal(), x - 0.015, y, z, 8);
    });
    return;
  }
  if (id === "dc-motor" || id === "water-pump") {
    const pump = id === "water-pump",
      centerX = pump ? 0.45 : 0,
      radius = pump ? 0.4 : 0.39;
    b.cylX(radius, pump ? 1.15 : 0.95, metal("#bac0c6"), centerX, 0.43, 0, 40);
    b.cylX(radius * 0.92, 0.13, plastic("#282c2e"), pump ? 1.07 : 0.53, 0.43, 0, 32);
    for (const end of [-1, 1])
      b.cylX(
        radius * 1.015,
        0.018,
        metal("#848c91"),
        centerX + end * (pump ? 0.55 : 0.44),
        0.43,
        0,
        40,
      );
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      b.cylX(
        0.031,
        0.006,
        plastic("#3b454b"),
        centerX - (pump ? 0.58 : 0.48),
        0.43 + Math.sin(angle) * radius * 0.73,
        Math.cos(angle) * radius * 0.73,
        12,
      );
    }
    b.cylX(0.065, pump ? 0.12 : 0.45, metal(), pump ? -0.19 : -0.67, 0.43, 0, 24);
    if (pump) {
      b.box(0.83, 0.69, 0.83, plastic("#e8e7d3"), -0.68, 0.08, 0);
      b.box(0.015, 0.61, 0.77, plastic("#b9bcaa"), -0.87, 0.12, 0);
      for (const z of [-0.415, 0.415])
        b.box(0.71, 0.015, 0.008, plastic("#b9bcaa"), -0.68, 0.32, z);
      b.cylX(0.13, 0.45, plastic("#edecdc"), -1.26, 0.43, 0, 24);
      b.cyl(0.13, 0.4, plastic("#edecdc"), -0.68, 0.77, 0, 24);
      for (const z of [-0.37, 0.37])
        for (const y of [0.17, 0.67]) b.cylX(0.05, 0.05, metal(), -1.12, y, z, 16);
      for (const z of [-0.36, 0.36]) b.box(0.54, 0.09, 0.17, plastic("#272c2e"), -0.55, 0, z);
      marking(b, "R385", 0.7, 0.17, 0.45, 0.745, 0, "#394247", 100);
    } else {
      b.cylX(0.21, 0.06, metal("#e1e3e5"), -0.5, 0.43, 0, 28);
      for (const z of [-0.22, 0.22]) b.box(0.16, 0.06, 0.09, plastic("#1c2023"), 0.4, 0.56, z);
    }
    def.pins.forEach((_, i) => {
      const [x, y, z] = pinLocal(def, i);
      b.box(0.12, 0.035, 0.07, metal("#b79454"), x - 0.06, y, z);
    });
    return;
  }
  if (id === "stepper") {
    b.cyl(0.55, 0.65, metal("#9fa5a5"), 0, 0, -0.07, 48);
    b.cyl(0.54, 0.025, metal("#c9ccca"), 0, 0.65, -0.07, 48);
    for (const side of [-1, 1]) {
      b.box(0.23, 0.045, 0.27, metal("#b8c0c1"), side * 0.57, 0.63, -0.07);
      b.add(
        new THREE.TorusGeometry(0.071, 0.025, 8, 24),
        metal("#c8ccca"),
        [side * 0.64, 0.674, -0.07],
        [Math.PI / 2, 0, 0],
      );
    }
    b.cyl(0.16, 0.065, metal(), 0, 0.675, -0.27, 28);
    const shaft = new THREE.Shape();
    shaft.moveTo(0.06, -0.067);
    shaft.absarc(0, 0, 0.09, -0.84, Math.PI * 2 - 0.84, false);
    shaft.lineTo(0.06, -0.067);
    shaft.closePath();
    b.add(
      new THREE.ExtrudeGeometry(shaft, { depth: 0.25, bevelEnabled: false }),
      metal("#b59b41"),
      [0, 0.74, -0.27],
      [-Math.PI / 2, 0, 0],
    );
    b.box(0.56, 0.57, 0.23, plastic("#1545b0"), 0, 0.05, 0.5);
    marking(b, "28BYJ-48", 0.52, 0.14, 0, 0.679, 0.18, "#3b474b", 100);
    const colors = ["#ec8b2f", "#e58ac2", "#e0cf32", "#3476d7", "#da3538"];
    def.pins.forEach((_, i) => {
      const [x, y, z] = pinLocal(def, i);
      leadBetween(b, [x, 0.17, 0.59], [x, y, z], colors[i]!, 0.022);
      b.cylZ(0.012, 0.08, metal(), x, y, z, 8);
    });
    return;
  }
  // PCB active buzzer: moulded cylinder, recessed sound port and polarity mark.
  const shell = plastic("#111719");
  b.add(new THREE.CylinderGeometry(0.42, 0.43, 0.59, 48, 1, true), shell, [0, 0.345, 0]);
  b.cyl(0.43, 0.045, shell, 0, 0.025, 0, 48);
  const top = new THREE.Shape();
  top.absarc(0, 0, 0.42, 0, Math.PI * 2, false);
  const port = new THREE.Path();
  port.absarc(0, 0, 0.062, 0, Math.PI * 2, true);
  top.holes.push(port);
  b.add(
    new THREE.ExtrudeGeometry(top, { depth: 0.025, bevelEnabled: false }),
    shell,
    [0, 0.64, 0],
    [-Math.PI / 2, 0, 0],
  );
  b.cyl(0.058, 0.08, plastic("#020304"), 0, 0.5, 0, 24);
  marking(b, "+", 0.15, 0.15, -0.23, 0.667, -0.12, "#b0bab3", 90);
  for (const y of [0.08, 0.62])
    b.add(
      new THREE.TorusGeometry(0.425, 0.009, 6, 48),
      plastic("#2a3133"),
      [0, y, 0],
      [Math.PI / 2, 0, 0],
    );
  def.pins.forEach((_, i) => {
    const [x, y, z] = pinLocal(def, i);
    leadBetween(b, [(i - 0.5) * 0.32, 0.04, 0.03], [x, y, z], "#c4c9c6", 0.017);
  });
}

function referenceDriver(b: B, def: PartDef) {
  const { id, w, d } = def;
  if (id === "tb6600") {
    b.box(1.72, 0.43, d, metal("#222629"), -0.1);
    // Fins stay below the faceplate; mounting flanges extend beyond each end.
    for (let i = 0; i < 9; i++)
      b.box(0.045, 0.13, d - 0.08, metal("#303538"), -0.9 + i * 0.19, 0.36, 0);
    for (const z of [-1.31, 1.31]) b.box(1.85, 0.065, 0.15, metal("#1b2022"), -0.12, 0.44, z);
    b.box(0.085, 0.13, d, metal("#171c1f"), -0.98, 0.43, 0);
    b.box(1.62, 0.04, 2.42, plastic("#292d30"), -0.13, 0.5, 0);
    for (const z of [-1.05, 1.04]) {
      b.cyl(0.065, 0.013, metal("#8c9191"), 0.43, 0.541, z, 24);
      b.box(0.083, 0.004, 0.012, plastic("#333a3d"), 0.43, 0.555, z);
      b.box(0.012, 0.004, 0.083, plastic("#333a3d"), 0.43, 0.555, z);
    }
    b.box(0.58, 0.055, 0.13, plastic("#111718"), -0.18, 0.54, -1.03);
    for (let i = 0; i < 6; i++)
      b.box(
        0.058,
        0.02,
        0.055,
        plastic("#d2d5ce"),
        -0.42 + i * 0.09,
        0.595,
        -1.04 + (i % 2 ? 0.025 : -0.025),
      );
    printSurface(
      b,
      1.52,
      2.34,
      -0.13,
      0.543,
      0,
      (ctx) => {
        ctx.fillStyle = "#e0e2db";
        ctx.strokeStyle = "#bdc3bc";
        ctx.lineWidth = 2;
        ctx.font = "34px monospace";
        ctx.fillText("Microstep Driver", 26, 163);
        ctx.font = "21px monospace";
        ctx.fillText("SW6 SW5 SW4 SW3 SW2 SW1", 115, 74);
        ctx.fillText("PWR/ALARM", 490, 88);
        const table = (y: number, headings: string[], rows: string[][]) => {
          const widths = [105, 105, 52, 52, 52],
            x = 26,
            h = 43;
          ctx.font = "18px monospace";
          ctx.textAlign = "center";
          [headings, ...rows].forEach((row, r) => {
            let xx = x;
            row.forEach((value, c) => {
              ctx.strokeRect(xx, y + r * h, widths[c]!, h);
              ctx.fillText(value, xx + widths[c]! / 2, y + r * h + 28);
              xx += widths[c]!;
            });
          });
          ctx.textAlign = "left";
        };
        table(
          188,
          ["Microstep", "Pulse/rev", "S1", "S2", "S3"],
          [
            ["NC", "NC", "ON", "ON", "ON"],
            ["1", "200", "ON", "ON", "OFF"],
            ["2/A", "400", "ON", "OFF", "ON"],
            ["2/B", "400", "OFF", "ON", "ON"],
            ["4", "800", "ON", "OFF", "OFF"],
            ["8", "1600", "OFF", "ON", "OFF"],
            ["16", "3200", "OFF", "OFF", "ON"],
            ["32", "6400", "OFF", "OFF", "OFF"],
          ],
        );
        table(
          622,
          ["Current(A)", "PK Current", "S4", "S5", "S6"],
          [
            ["0.5", "0.7", "ON", "ON", "ON"],
            ["1.0", "1.2", "ON", "OFF", "ON"],
            ["1.5", "1.7", "ON", "ON", "OFF"],
            ["2.0", "2.2", "ON", "OFF", "OFF"],
            ["2.5", "2.7", "OFF", "ON", "ON"],
            ["2.8", "2.9", "OFF", "OFF", "ON"],
            ["3.0", "3.2", "OFF", "ON", "OFF"],
            ["3.5", "4.0", "OFF", "OFF", "OFF"],
          ],
        );
        const names = [
          "ENA−(ENA)",
          "ENA+(+5V)",
          "DIR−(DIR)",
          "DIR+(+5V)",
          "PUL−(PUL)",
          "PUL+(+5V)",
          "B−",
          "B+",
          "A−",
          "A+",
          "GND−",
          "VCC+",
        ];
        ctx.font = "23px monospace";
        names.forEach((label, i) =>
          ctx.fillText(label, 492, ((0.22 + i * 0.18 + (i >= 6 ? 0.07 : 0)) / 2.34) * 1280 + 8),
        );
        ctx.font = "26px monospace";
        ctx.fillText("DC: 9–42 VDC", 63, 1101);
      },
      [768, 1280],
    );
    for (const z of [-0.485, 0.61]) b.box(0.23, 0.26, 1.06, plastic("#34744d"), 0.93, 0.14, z);
  } else {
    pcb(b, w, d, def.color);
    if (id === "l298n") {
      b.box(0.95, 0.12, 0.48, metal("#1b2022"), 0, PCB_T, -0.49);
      for (let i = 0; i < 7; i++)
        b.box(0.055, 0.58, 0.48, metal("#22272a"), -0.43 + i * 0.14, 0.18, -0.49);
      chip(b, 0.7, 0.16, 0, -0.19, true);
      for (const x of [-0.34, 0.37]) {
        b.cyl(0.17, 0.31, plastic("#292b2b"), x, PCB_T, 0.3, 24);
        b.cyl(0.15, 0.006, metal(), x, 0.372, 0.3, 24);
      }
      marking(b, "L298N", 0.53, 0.15, 0, 0.068, -0.03);
    } else {
      b.package("dip", 0.95, 0.15, 0.35, -0.13, PCB_T, -0.05, Math.PI / 2, {
        n: 16,
        text: ["ULN2003A"],
      });
      const socket = plastic("#e8e8db");
      b.box(0.27, 0.035, 0.76, socket, 0.36, PCB_T, -0.2);
      for (const x of [0.245, 0.475]) b.box(0.04, 0.19, 0.76, socket, x, 0.095, -0.2);
      for (const z of [-0.56, 0.16]) b.box(0.27, 0.19, 0.04, socket, 0.36, 0.095, z);
      for (let i = 0; i < 5; i++)
        b.box(0.025, 0.11, 0.025, metal("#c6b368"), 0.36, 0.095, -0.48 + i * 0.14);
      for (let i = 0; i < 4; i++) {
        b.cyl(0.065, 0.04, glass("#deded0", 0.8), 0.57, PCB_T, 0.03 + i * 0.14, 16);
        smd(b, 0.18 + i * 0.12, 0.43, "#b29968");
      }
    }
  }
  def.pins.forEach((pin, i) => {
    const [x, y, z] = pinLocal(def, i),
      screw =
        id === "tb6600" ||
        (id === "l298n" && (/^OUT/.test(pin.name) || ["VS", "GND", "5V_LOGIC"].includes(pin.name)));
    if (screw) {
      b.box(
        0.17,
        0.25,
        0.17,
        plastic(id === "tb6600" ? "#439662" : "#2f91c1"),
        x,
        id === "tb6600" ? 0.14 : 0.06,
        z,
      );
      b.cyl(0.056, 0.012, metal(), x, y - 0.025, z, 16);
      b.box(0.075, 0.004, 0.012, plastic("#323c40"), x, y - 0.012, z);
    } else {
      b.box(0.1, 0.1, 0.1, plastic("#14191b"), x, PCB_T, z);
      b.box(0.024, 0.17, 0.024, metal("#d1b777"), x, y - 0.1, z);
    }
    if (id !== "tb6600") marking(b, pin.name, 0.15, 0.065, x, 0.067, z + 0.11, "#edf1e9", 130);
  });
}

function actuator(b: B, def: PartDef) {
  const { w, d, id } = def;
  if (["l298n", "tb6600", "uln2003"].includes(id)) {
    referenceDriver(b, def);
    return;
  }
  if (
    [
      "sg90",
      "mg995",
      "dc-motor",
      "stepper",
      "buzzer",
      "relay",
      "relay-2",
      "relay-8",
      "water-pump",
    ].includes(id)
  ) {
    referenceActuator(b, def);
    return;
  }
  switch (id) {
    case "sg90":
    case "mg995": {
      const large = id === "mg995";
      const blue = plastic(large ? "#333941" : "#2f6fd6");
      b.box(large ? 1.35 : 0.95, 0.75, large ? 0.75 : 0.5, blue, -0.05, 0.05, -0.05);
      b.box(large ? 1.7 : 1.3, 0.05, large ? 0.75 : 0.5, blue, -0.05, 0.55, -0.05);
      b.cyl(0.25, 0.15, blue, 0.2, 0.8, -0.05, 24);
      b.cyl(0.07, 0.12, plastic("#f3f3f3"), 0.2, 0.95, -0.05, 16);
      const horn = b.box(0.75, 0.05, 0.12, plastic("#f6f6f6"), 0.2, 1.03, -0.05);
      horn.rotation.y = 0.5;
      legsDown(b, def, 0.4);
      break;
    }
    case "dc-motor": {
      b.cylX(0.36, 0.95, metal("#c4c9ce"), 0, 0.42, -0.05, 32);
      b.cylX(0.3, 0.06, plastic("#f1c40f"), -0.5, 0.42, -0.05, 28);
      b.cylX(0.12, 0.1, metal("#aab0b5"), 0.52, 0.42, -0.05);
      b.cylX(0.03, 0.35, metal("#eee"), 0.75, 0.42, -0.05, 10);
      legsDown(b, def, 0.4);
      break;
    }
    case "stepper": {
      b.cyl(0.5, 0.5, metal("#c8ccd0"), 0, 0, -0.1, 40);
      b.cyl(0.18, 0.08, metal("#aab"), 0.1, 0.5, -0.25, 20);
      b.cyl(0.05, 0.25, metal("#eee"), 0.1, 0.58, -0.25, 10);
      b.box(1.3, 0.04, 0.22, metal("#b8bec4"), 0, 0.46, -0.1); // ears
      b.box(0.45, 0.35, 0.25, plastic("#2f6fd6"), 0, 0, 0.42);
      legsDown(b, def, 0.35);
      break;
    }
    case "l298n": {
      pcb(b, w, d, "#c0281e");
      headers(b, def, PCB_T + 0.1);
      // heatsink with fins
      const hs = metal("#1d1d1f");
      b.box(0.9, 0.15, 0.6, hs, 0, PCB_T, -0.35);
      for (let i = 0; i < 7; i++) b.box(0.05, 0.55, 0.6, hs, -0.42 + i * 0.14, PCB_T + 0.15, -0.35);
      terminal(b, 2, -w / 2 + 0.25, -0.1, "#2f6fd6");
      terminal(b, 2, w / 2 - 0.25, -0.1, "#2f6fd6");
      terminal(b, 3, 0, 0.25, "#2f6fd6");
      b.cyl(0.18, 0.35, std("#1a1a1a"), -0.55, PCB_T, 0.3, 20);
      break;
    }
    case "tb6600": {
      b.box(w, 0.42, d, metal("#40464a"));
      for (let i = 0; i < 9; i++)
        b.box(0.07, 0.12, d * 0.66, metal("#666d70"), -w / 2 + 0.22 + i * 0.19, 0.42, 0);
      b.box(w * 0.73, 0.015, d * 0.52, plastic("#21282b"), 0, 0.54, 0);
      terminal(b, 4, -0.48, d / 2 - 0.25);
      terminal(b, 5, 0.45, d / 2 - 0.25);
      break;
    }
    case "uln2003": {
      pcb(b, w, d, "#2b8a3e");
      headers(b, def, PCB_T + 0.1);
      chip(b, 0.7, 0.25, -0.1, -0.05);
      b.box(0.65, 0.3, 0.2, plastic("#f2f2f2"), 0.2, PCB_T, -0.3);
      for (let i = 0; i < 4; i++)
        b.cyl(0.04, 0.06, glass("#ff2020", 0.9), 0.4, PCB_T, -0.28 + i * 0.14, 10);
      break;
    }
    case "relay": {
      pcb(b, w, d, "#1f4fa3");
      headers(b, def, PCB_T + 0.1);
      b.box(0.75, 0.6, 0.55, plastic("#1e5bd8"), -0.25, PCB_T, -0.12);
      marking(b, "SRD-05VDC", 0.65, 0.17, -0.25, PCB_T + 0.602, -0.2);
      marking(b, "10A 250VAC", 0.6, 0.12, -0.25, PCB_T + 0.603, 0);
      terminal(b, 3, 0.5, -0.1, "#2e9d4a");
      break;
    }
    case "water-pump": {
      b.cylZ(0.42, 0.9, plastic("#2d7696"), 0, 0.48, -0.08);
      b.cylZ(0.2, 0.2, plastic("#252f37"), 0, 0.48, 0.44);
      b.cyl(0.12, 0.42, plastic("#e1e7e8"), 0.25, 0.5, 0);
      legsDown(b, def, 0.12);
      break;
    }
    default: {
      // buzzer
      b.cyl(0.33, 0.45, plastic("#141414"), 0, 0, -0.05, 32);
      b.cyl(0.06, 0.01, std("#000"), 0, 0.45, -0.05, 12);
      b.add(
        new THREE.TorusGeometry(0.2, 0.01, 6, 24),
        std("#333"),
        [0, 0.455, -0.05],
        [Math.PI / 2, 0, 0],
      );
      legsDown(b, def, 0.05);
    }
  }
}

function display(b: B, def: PartDef) {
  const { w, d, id } = def;
  if (id.startsWith("led")) {
    const c = id === "led-red" ? "#ff2a2a" : id === "led-green" ? "#2aff7a" : "#f4f4ff";
    b.cyl(0.2, 0.05, glass(c, 0.85), 0, 0.28, -0.05, 24);
    b.cyl(0.17, 0.25, glass(c, 0.75), 0, 0.33, -0.05, 24);
    b.add(
      new THREE.SphereGeometry(0.17, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      glass(c, 0.75),
      [0, 0.58, -0.05],
    );
    b.box(0.045, 0.27, 0.035, metal(), -0.065, 0.29, -0.05);
    b.box(0.095, 0.12, 0.065, metal(), 0.055, 0.4, -0.05);
    b.box(0.06, 0.009, 0.02, std("#ddd3a9"), 0, 0.51, -0.05);
    legsDown(b, def, 0.28);
    return;
  }
  if (id === "seven-seg") {
    b.box(w, 0.35, d, plastic("#111"));
    const segmentStart = b.g.children.length;
    const seg = glass("#ff2a2a", 0.55);
    const t = 0.36;
    const L = 0.45;
    b.box(L, 0.01, 0.07, seg, 0, t, -0.42);
    b.box(L, 0.01, 0.07, seg, 0, t, -0.05);
    b.box(L, 0.01, 0.07, seg, 0, t, 0.32);
    for (const sx of [-1, 1])
      for (const sz of [-0.24, 0.14]) b.box(0.07, 0.01, 0.32, seg, sx * 0.25, t, sz);
    b.cyl(0.04, 0.01, seg, 0.35, t, 0.36, 10);
    b.g.children.slice(segmentStart).forEach((object, i) => {
      if (object instanceof THREE.Mesh) {
        object.name = `demo-segment-${["a", "g", "d", "f", "e", "b", "c", "dp"][i]}`;
        object.material = seg.clone();
      }
    });
    def.pins.forEach((_, i) => {
      const [x, y, z] = pinLocal(def, i);
      b.cylZ(0.014, 0.26, metal(), x, y, z > 0 ? z - 0.06 : z + 0.06, 8);
    });
    return;
  }
  // LCD / OLED
  const isLcd = id === "lcd-i2c" || id === "lcd-1602";
  pcb(b, w, d, isLcd ? "#1f7a3e" : "#14254a");
  def.pins.forEach((pin, i) => {
    const [x, y, z] = pinLocal(def, i);
    b.box(0.11, 0.1, 0.11, plastic("#171a1b"), id === "lcd-i2c" ? -w / 2 + 0.03 : x, PCB_T, z);
    if (id === "lcd-i2c") b.cylX(0.017, 0.3, metal("#d3b976"), x, y, z, 8);
    else b.box(0.025, 0.18, 0.025, metal("#d3b976"), x, 0.1, z);
    marking(
      b,
      pin.name,
      0.14,
      0.065,
      id === "lcd-i2c" ? -w / 2 + 0.2 : x,
      0.067,
      id === "lcd-i2c" ? z : z + 0.12,
      "#ebf2ed",
      130,
    );
  });
  if (isLcd) {
    b.box(w * 0.88, 0.25, d * 0.62, plastic("#1a1a1a"), 0, PCB_T, -0.12);
    for (const z of [-d * 0.31 - 0.12, d * 0.31 - 0.12])
      b.box(w * 0.87, 0.015, 0.027, metal("#4b5353"), 0, 0.304, z);
    for (const x of [-w * 0.44, w * 0.44]) {
      b.box(0.027, 0.015, d * 0.6, metal("#4b5353"), x, 0.304, -0.12);
      for (const z of [-0.31, 0.22]) b.box(0.08, 0.06, 0.1, metal("#6f7675"), x, 0.1, z);
    }

    b.box(
      w * 0.78,
      0.01,
      d * 0.42,
      std("#9fd12e", { emissive: "#7bb31a", emissiveIntensity: 0.35, roughness: 0.2 }),
      0,
      PCB_T + 0.25,
      -0.12,
    );
    printSurface(b, w * 0.74, d * 0.38, 0, PCB_T + 0.263, -0.12, (ctx) => {
      ctx.fillStyle = "#456527";
      for (let row = 0; row < 2; row++)
        for (let col = 0; col < 16; col++) {
          for (let sy = 0; sy < 7; sy++)
            for (let sx = 0; sx < 5; sx++)
              ctx.fillRect(col * 32 + sx * 4 + 5, row * 128 + sy * 12 + 20, 3, 9);
        }
    });
    const back = new B();
    pcb(back, w * 0.85, d * 0.75, "#266d41", false);
    for (const x of [-0.6, 0.55]) back.cyl(0.18, 0.04, plastic("#171b19"), x, PCB_T, 0, 24);
    if (id === "lcd-i2c") {
      back.box(1.2, 0.06, 0.4, plastic("#17242c"), -0.2, 0.11, 0);
      chip(back, 0.4, 0.18, -0.2, 0, true);
      marking(back, "PCF8574T", 0.32, 0.13, -0.2, 0.159, 0, "#aab4ac", 38);
      for (let i = 0; i < 8; i++) smd(back, -0.75 + i * 0.18, -0.35, i % 2 ? "#b09b76" : "#272b2b");
      back.box(0.2, 0.12, 0.2, plastic("#24529d"), 0.35, 0.11, 0);
    }
    back.g.rotation.x = Math.PI;
    back.g.position.y = -0.01;
    b.g.add(back.g);
  } else {
    b.box(w * 0.92, 0.06, d * 0.6, plastic("#0b0b0b"), 0, PCB_T, -0.12);
    b.box(
      w * 0.82,
      0.005,
      d * 0.45,
      std("#1d1044", { roughness: 0.1, emissive: "#25114b", emissiveIntensity: 0.12 }),
      0,
      PCB_T + 0.06,
      -0.14,
    );
    b.box(0.46, 0.015, 0.22, plastic("#b79928"), 0, 0.067, 0.36);
    b.box(0.4, 0.02, 0.19, plastic("#101515"), 0, 0.083, 0.36);
    for (let i = 0; i < 24; i++)
      b.box(0.006, 0.003, 0.17, metal("#b89c49"), -0.19 + i * 0.0165, 0.106, 0.36);
    const back = new B();
    chip(back, 0.29, 0.16, 0, 0.03, true);
    for (let i = 0; i < 12; i++)
      smd(
        back,
        -0.32 + (i % 4) * 0.21,
        -0.26 + Math.floor(i / 4) * 0.19,
        i % 3 ? "#bba67e" : "#272d2c",
      );
    marking(back, "IIC ADDRESS SELECT", 0.77, 0.08, 0, 0.065, -0.38, "#dce7dc", 38);
    back.g.rotation.x = Math.PI;
    back.g.position.y = -0.018;
    b.g.add(back.g);
  }
}

/** S-60-12 enclosure proportions follow the 110 × 78 × 36 mm reference variant. */
function enclosedSupply(b: B, def: PartDef) {
  const steel = metal("#c3c9ca"),
    shadow = plastic("#172226"),
    base = metal("#9ca6a9");
  const W = 1.56,
    D = 2.2,
    H = 0.72;
  b.box(W, 0.035, D, base, 0, 0, 0);
  b.box(W - 0.12, 0.04, D - 0.16, plastic("#21533e"), 0, 0.04, 0);
  b.box(0.51, 0.32, 0.47, plastic("#323834"), 0, 0.08, -0.24);
  b.box(0.38, 0.29, 0.49, plastic("#d5b342"), 0, 0.1, -0.24);
  for (const x of [-0.49, -0.24]) {
    b.cyl(0.095, 0.32, plastic("#252c2b"), x, 0.075, -0.73, 28);
    b.cyl(0.085, 0.008, metal("#c3cbc4"), x, 0.395, -0.73, 28);
  }
  for (let i = 0; i < 4; i++)
    b.box(0.025, 0.38, 0.47, metal("#a7afb0"), 0.43 + i * 0.065, 0.065, -0.2);
  // A perforated sheet has genuine openings, not black discs on a solid box.
  const roof = new THREE.Shape();
  roof.moveTo(-W / 2, -0.92);
  roof.lineTo(W / 2, -0.92);
  roof.lineTo(W / 2, 0.92);
  roof.lineTo(-W / 2, 0.92);
  roof.closePath();
  for (let row = 0; row < 9; row++)
    for (let col = 0; col < 7; col++) {
      const x = -0.65 + col * 0.205 + (row % 2) * 0.025,
        z = -0.8 + row * 0.19;
      if (x > 0.64 || (x > -0.23 && x < 0.26 && z > -0.67 && z < 0.6)) continue;
      const hole = new THREE.Path();
      for (let i = 0; i < 6; i++) {
        const a = (-i * Math.PI) / 3;
        const hx = x + Math.cos(a) * 0.066,
          hz = z + Math.sin(a) * 0.066;
        if (i) hole.lineTo(hx, hz);
        else hole.moveTo(hx, hz);
      }
      hole.closePath();
      roof.holes.push(hole);
    }
  b.add(
    new THREE.ExtrudeGeometry(roof, { depth: 0.018, bevelEnabled: false }),
    steel,
    [0, H, -0.16],
    [-Math.PI / 2, 0, 0],
  );
  // Folded side walls, with open ventilation slots through the metal.
  for (const side of [-1, 1]) {
    const panel = new THREE.Shape();
    panel.moveTo(-0.96, 0.035);
    panel.lineTo(0.96, 0.035);
    panel.lineTo(0.96, H);
    panel.lineTo(-0.96, H);
    panel.closePath();
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 9; col++) {
        const x = -0.82 + col * 0.2,
          y = 0.22 + row * 0.15;
        const hole = new THREE.Path();
        hole.moveTo(x - 0.055, y - 0.035);
        hole.lineTo(x - 0.055, y + 0.035);
        hole.lineTo(x + 0.055, y + 0.035);
        hole.lineTo(x + 0.055, y - 0.035);
        hole.closePath();
        panel.holes.push(hole);
      }
    b.add(
      new THREE.ExtrudeGeometry(panel, { depth: 0.018, bevelEnabled: false }),
      steel,
      [side * (W / 2 - 0.018), 0, -0.13],
      [0, Math.PI / 2, 0],
    );
  }
  b.box(W, 0.68, 0.023, steel, 0, 0.035, -1.09);
  for (const x of [-0.66, 0.66])
    for (const z of [-0.94, 0.63]) {
      b.cyl(0.038, 0.01, metal("#a1a9aa"), x, H + 0.019, z, 20);
      b.box(0.045, 0.003, 0.008, shadow, x, H + 0.03, z);
    }
  // Five protected screw terminals along the short front edge.
  const positions: V3[] = [];
  const names = ["L", "N", "⏚", "−V", "+V"];
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.28;
    b.box(0.27, 0.3, 0.35, plastic("#262b2a"), x, 0.055, 0.93);
    b.box(0.23, 0.017, 0.24, metal("#c2b579"), x, 0.31, 0.93);
    b.cyl(0.068, 0.025, metal("#ccd1cc"), x, 0.329, 0.93, 24);
    b.box(0.092, 0.003, 0.013, shadow, x, 0.355, 0.93);
    b.box(0.013, 0.003, 0.092, shadow, x, 0.355, 0.93);
    b.box(0.16, 0.12, 0.018, shadow, x, 0.11, 1.112);
    b.box(0.11, 0.015, 0.13, metal("#c4ad62"), x, 0.12, 1.06);
    marking(b, names[i]!, 0.19, 0.1, x, 0.375, 0.69, "#151f21", 95);
    positions.push([x, 0.354, 0.93]);
  }
  b.box(1.48, 0.3, 0.018, glass("#da9c3a", 0.35), 0, 0.37, 0.73);
  b.cyl(
    0.04,
    0.025,
    std("#65b852", { emissive: "#58b443", emissiveIntensity: 0.65 }),
    0.66,
    0.1,
    0.61,
    18,
  );
  b.cyl(0.06, 0.055, plastic("#e09532"), 0.66, 0.1, 0.83, 20);
  b.box(0.07, 0.003, 0.012, shadow, 0.66, 0.157, 0.83);
  // Model and caution labels remain separate from the vent openings.
  const labelStart = b.g.children.length;
  printSurface(b, 1.28, 0.45, 0, H + 0.021, -0.17, (ctx) => {
    ctx.fillStyle = "#f2edbd";
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "#202b29";
    ctx.textAlign = "center";
    ctx.font = "bold 38px Arial";
    ctx.fillText("CAUTION", 256, 54);
    ctx.font = "22px Arial";
    ctx.fillText("HIGH VOLTAGE", 256, 104);
    ctx.fillText("DO NOT REMOVE COVER", 256, 151);
    ctx.font = "bold 30px Arial";
    ctx.fillText("S-60-12 · 12V 5A", 256, 211);
  });
  if (b.g.children[labelStart])
    b.g.children[labelStart]!.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  // Mounting flanges and screw/keyhole details are visible from underneath.
  for (const z of [-1.12, 1.12])
    for (const x of [-0.58, 0.58]) {
      b.box(0.22, 0.025, 0.14, base, x, 0, z);
      b.add(
        new THREE.TorusGeometry(0.04, 0.012, 6, 16),
        steel,
        [x, -0.004, z],
        [Math.PI / 2, 0, 0],
      );
    }
  for (const x of [-0.62, 0.62])
    for (const z of [-0.81, 0.6]) {
      b.cyl(0.03, 0.015, steel, x, -0.018, z, 16);
      b.box(0.04, 0.002, 0.008, shadow, x, -0.02, z);
    }
  b.g.userData["pinPositions"] = positions;
}

function passive(b: B, def: PartDef) {
  const { id } = def;
  if (["power-source", "power-switch", "xl4015", "s-60-12"].includes(id)) {
    if (id === "power-source") {
      b.box(1.1, 0.6, 0.72, plastic("#344e65"));
      b.box(1.12, 0.06, 0.74, plastic("#202930"), 0, 0.6);
      marking(b, def.name, 0.95, 0.38, 0, 0.665, 0, "#e8eee8", 105);
      const start = b.g.children.length;
      printSurface(b, 0.69, 0.2, 0, 0.45, 0.372, (ctx) => {
        ctx.fillStyle = "#10261f";
        ctx.fillRect(0, 0, 512, 256);
        ctx.fillStyle = "#9de5a3";
        ctx.textAlign = "center";
        ctx.font = "bold 90px monospace";
        const volts = def.pins.find((p) => p.name === "PLUS")?.voltage ?? 5;
        ctx.fillText(`${volts.toFixed(1)} V`, 256, 164);
      });
      if (b.g.children[start]) b.g.children[start]!.rotation.set(0, 0, 0);
      for (const [i, color] of ["#cf5448", "#262e30"].entries()) {
        const x = (i - 0.5) * 0.4;
        b.cylZ(0.065, 0.06, plastic(color), x, 0.22, 0.47, 24);
        b.cylZ(0.025, 0.065, metal("#c3b171"), x, 0.22, 0.48, 16);
      }
    } else if (id === "power-switch") {
      b.box(0.7, 0.3, 0.55, plastic("#171b1e"));
      b.box(0.48, 0.1, 0.4, plastic("#3d4447"), 0, 0.3);
      marking(b, "I / O", 0.35, 0.22, 0, 0.405, 0, "#f0f1e9", 145);
    } else if (id === "xl4015") {
      pcb(b, def.w, def.d, "#267eb0");
      // Exposed toroidal choke: individual enamelled windings, not a smooth can.
      const core = plastic("#747133"),
        winding = metal("#b86b28");
      b.add(
        new THREE.TorusGeometry(0.145, 0.066, 16, 48),
        core,
        [-0.17, 0.18, 0],
        [Math.PI / 2, 0, 0],
      );
      const points: THREE.Vector3[] = [];
      for (let j = 0; j <= 1800; j++) {
        const t = (j / 1800) * Math.PI * 2,
          q = t * 24,
          r = 0.145 + 0.074 * Math.cos(q);
        points.push(
          new THREE.Vector3(-0.17 + r * Math.cos(t), 0.18 + 0.074 * Math.sin(q), r * Math.sin(t)),
        );
      }
      b.add(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 1800, 0.009, 5, false),
        winding,
        [0, 0, 0],
      );
      // Electrolytic sleeve, rolled rim, scored aluminium pressure vent.
      for (const [x, z, r, h] of [
        [-0.55, 0, 0.125, 0.28],
        [0.55, 0.22, 0.105, 0.22],
      ] as const) {
        b.cyl(r, h, plastic("#202b31"), x, PCB_T, z, 40);
        b.cyl(r * 0.96, 0.009, metal("#b9c1c2"), x, PCB_T + h, z, 40);
        for (const yy of [PCB_T + 0.015, PCB_T + h - 0.006])
          b.add(new THREE.TorusGeometry(r, 0.006, 6, 40), metal(), [x, yy, z], [Math.PI / 2, 0, 0]);
        for (const rot of [Math.PI / 4, -Math.PI / 4])
          b.box(r * 1.45, 0.002, 0.007, plastic("#626b6e"), x, PCB_T + h + 0.01, z, [0, rot, 0]);
        // The polarity stripe follows the curved sleeve.
        b.add(
          new THREE.CylinderGeometry(r + 0.001, r + 0.001, h * 0.82, 8, 1, true, 0, 0.35),
          std("#b7c6c9"),
          [x, PCB_T + h / 2, z],
        );
      }
      b.box(0.3, 0.17, 0.25, plastic("#1755ad"), 0.45, PCB_T, -0.12);
      b.box(0.25, 0.012, 0.21, plastic("#3577d6"), 0.45, 0.23, -0.12);
      b.cyl(0.058, 0.018, metal("#c5a54e"), 0.45, 0.242, -0.12, 24);
      b.box(0.085, 0.003, 0.014, plastic("#51472b"), 0.45, 0.261, -0.12);
      marking(b, "ADJ", 0.18, 0.06, 0.45, 0.247, -0.205, "#e7edf1", 80);
      // Five-lead power package with exposed mounting tab.
      b.box(0.3, 0.025, 0.34, metal(), 0.19, PCB_T, 0.13);
      b.box(0.29, 0.085, 0.23, plastic("#202326"), 0.19, PCB_T + 0.025, 0.16);
      for (let i = 0; i < 5; i++) {
        const x = 0.19 + (i - 2) * 0.052;
        b.box(0.024, 0.025, 0.12, metal(), x, PCB_T, 0.32);
        b.box(0.024, 0.07, 0.025, metal(), x, PCB_T, 0.27);
      }
      marking(b, "XL4015", 0.25, 0.07, 0.19, 0.172, 0.13, "#c8ccce", 70);
      marking(b, "DC-DC", 0.26, 0.07, -0.12, 0.063, -0.33, "#ecf3ed", 75);
      for (const [x, z] of [
        [-0.38, -0.27],
        [0.1, -0.25],
        [0.12, -0.12],
        [0.37, 0.33],
      ] as const)
        smd(b, x, z);
      b.box(0.17, 0.06, 0.095, plastic("#22272b"), -0.12, PCB_T, 0.29);
      for (const x of [-0.22, -0.02]) b.box(0.035, 0.03, 0.1, metal(), x, PCB_T, 0.29);
      marking(b, "SS54", 0.14, 0.05, -0.12, 0.122, 0.29, "#bec7c8", 65);
    } else {
      enclosedSupply(b, def);
      return;
    }
    def.pins.forEach((pin, i) => {
      const [x, y, z] = pinLocal(def, i);
      b.box(0.16, 0.12, 0.14, plastic("#243d45"), x, y - 0.12, z);
      b.cyl(0.045, 0.012, metal(), x, y, z, 16);
      if (id === "xl4015") {
        b.box(0.067, 0.003, 0.01, plastic("#344044"), x, y + 0.012, z);
        b.box(0.01, 0.003, 0.067, plastic("#344044"), x, y + 0.012, z);
        b.box(0.1, 0.06, 0.006, plastic("#0c1b20"), x, y - 0.09, z + 0.073);
        b.box(0.065, 0.025, 0.008, metal("#b79b56"), x, y - 0.075, z + 0.077);
        marking(b, pin.name, 0.19, 0.065, x * 0.8, PCB_T + 0.003, z * 0.64, "#eff6ee", 70);
      }
    });
    return;
  }
  if (id === "breadboard" || id === "breadboard-400") {
    b.box(def.w, 0.16, def.d, plastic("#eeede5"));
    for (const z of [-1.1, 1.1]) b.box(def.w - 0.08, 0.025, 0.46, plastic("#f8f7f0"), 0, 0.16, z);
    for (const z of [-0.48, 0.48]) b.box(def.w - 0.08, 0.025, 0.8, plastic("#faf9f2"), 0, 0.16, z);
    b.box(def.w - 0.18, 0.006, 0.15, plastic("#b7b9b1"), 0, 0.16, 0);
    const holes = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.046, 0.008, 0.05),
      plastic("#343a39"),
      def.pins.length,
    );
    const rim = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.068, 0.005, 0.072),
      plastic("#bcbeb5"),
      def.pins.length,
    );
    const matrix = new THREE.Matrix4();
    def.pins.forEach((_, i) => {
      const [x, y, z] = pinLocal(def, i);
      matrix.makeTranslation(x, y - 0.005, z);
      holes.setMatrixAt(i, matrix);
      matrix.makeTranslation(x, y - 0.01, z);
      rim.setMatrixAt(i, matrix);
    });
    holes.raycast = () => {};
    rim.raycast = () => {};
    b.g.add(rim, holes);
    for (const z of [-1.31, 0.91]) b.box(def.w - 0.5, 0.005, 0.015, std("#dc3e3c"), 0, 0.19, z);
    for (const z of [-0.91, 1.31]) b.box(def.w - 0.5, 0.005, 0.015, std("#3582c4"), 0, 0.19, z);
    for (const z of [-1.31, 0.91])
      for (const x of [-def.w / 2 + 0.12, def.w / 2 - 0.12])
        marking(b, "+", 0.15, 0.13, x, 0.196, z, "#dc3e3c", 160);
    for (const z of [-0.91, 1.31])
      for (const x of [-def.w / 2 + 0.12, def.w / 2 - 0.12])
        marking(b, "−", 0.15, 0.13, x, 0.196, z, "#3582c4", 160);
    for (const x of [-def.w * 0.35, 0, def.w * 0.35])
      for (const side of [-1, 1]) {
        b.box(0.18, 0.07, 0.09, plastic("#e2e4d9"), x, 0.05, side * def.d * 0.5);
      }
    b.box(def.w - 0.08, 0.012, def.d - 0.08, plastic("#c4c8bd"), 0, -0.015, 0);
    for (const z of [-0.65, 0.65])
      b.box(def.w - 0.28, 0.008, 0.82, plastic("#e9e4d4"), 0, -0.024, z);
    const columns = id === "breadboard-400" ? 30 : 63;
    printSurface(
      b,
      def.w,
      1.86,
      0,
      0.194,
      0,
      (ctx) => {
        ctx.fillStyle = "#737972";
        ctx.font = "16px monospace";
        ctx.textAlign = "center";
        for (let n = 1; n <= columns; n++) {
          const x = (((n - 1 - (columns - 1) / 2) * 0.125) / def.w + 0.5) * 1024;
          if (columns === 30 || n === 1 || n % 5 === 0) {
            ctx.fillText(String(n), x, 22);
            ctx.fillText(String(n), x, 492);
          }
        }
        "ABCDEFGHIJ".split("").forEach((row, i) => {
          const z = i < 5 ? -0.73 + i * 0.125 : 0.23 + (i - 5) * 0.125,
            y = (z / 1.86 + 0.5) * 512;
          ctx.fillText(row, 24, y + 5);
          ctx.fillText(row, 1000, y + 5);
        });
      },
      [1024, 512],
    );
    return;
  }
  if (id === "resistor-220" || id === "resistor-10k" || id === "resistor-variable") {
    const profile = [
      [0.055, -0.3],
      [0.09, -0.26],
      [0.105, -0.2],
      [0.08, -0.14],
      [0.08, 0.14],
      [0.105, 0.2],
      [0.09, 0.26],
      [0.055, 0.3],
    ].map(([r, x]) => new THREE.Vector2(r, x));
    b.add(
      new THREE.LatheGeometry(profile, 32),
      std("#d4b583", { roughness: 0.6 }),
      [0, 0.15, -0.03],
      [0, 0, Math.PI / 2],
    );
    const resistance = Number(
      /· ([\d.]+) Ω/.exec(def.name)?.[1] ?? (id === "resistor-10k" ? 10000 : 220),
    );
    const palette = [
      "#171717",
      "#7a4a1f",
      "#e5484d",
      "#ea8b20",
      "#edcf35",
      "#37874c",
      "#327bc1",
      "#8955ab",
      "#888888",
      "#eeeeec",
    ];
    const exponent = Math.floor(Math.log10(resistance)) - 1,
      digits = Math.min(99, Math.round(resistance / 10 ** exponent));
    const bands = [
      palette[Math.floor(digits / 10)]!,
      palette[digits % 10]!,
      exponent === -2 ? "#c4c7c9" : exponent < 0 ? "#d4af37" : palette[Math.min(9, exponent)]!,
      "#d4af37",
    ];
    for (const [i, x] of [-0.17, -0.08, 0.01, 0.15].entries()) {
      const c = bands[i] ?? "#d4af37";
      b.cylX(Math.abs(x) >= 0.15 ? 0.098 : 0.082, 0.035, std(c), x, 0.15, -0.03, 32);
    }
    def.pins.forEach((_, index) => {
      const [x, y, z] = pinLocal(def, index);
      const side = index === 0 ? -1 : 1;
      const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.3, 0.15, -0.03),
        new THREE.Vector3(side * 0.43, 0.15, -0.03),
        new THREE.Vector3(side * 0.46, 0.12, 0.13),
        new THREE.Vector3(x, y, z),
      ]);
      b.add(new THREE.TubeGeometry(path, 16, 0.015, 8, false), metal(), [0, 0, 0]);
    });
    return;
  }
  if (id === "push-button") {
    b.box(0.6, 0.2, 0.6, plastic("#1a1a1a"), 0, 0, -0.03);
    b.box(0.6, 0.01, 0.6, metal("#c9ced3"), 0, 0.2, -0.03);
    for (const x of [-0.23, 0.23])
      for (const z of [-0.26, 0.2]) b.cyl(0.024, 0.008, metal("#8e989e"), x, 0.211, z, 12);
    b.cyl(0.17, 0.18, plastic("#2c2c2c"), 0, 0.2, -0.03, 24).name = "demo-button-cap";
    legsDown(b, def, 0.05);
    return;
  }
  // Legacy capacitor model for circuits created before the PDF catalog was imported.
  b.cyl(0.22, 0.65, std("#1d3fa0", { roughness: 0.35 }), 0, 0.12, -0.03, 28);
  b.cyl(0.2, 0.01, metal("#c9ced3"), 0, 0.77, -0.03, 28);
  b.box(0.08, 0.65, 0.02, std("#e6e6e6"), 0.12, 0.12, 0.17);
  legsDown(b, def, 0.12);
}

function wireless(b: B, def: PartDef) {
  referenceRadio(b, def);
}

function referenceRadio(b: B, def: PartDef) {
  const { id, w, d } = def;
  pcb(b, w, d, def.color, id === "rfid-rc522");
  const rfid = id === "rfid-rc522",
    bluetooth = id === "hc05",
    esp = id === "esp8266-module";
  if (rfid) {
    printSurface(b, 1.4, 1.7, 0, 0.067, -0.28, (ctx) => {
      ctx.strokeStyle = "#c3b35b";
      ctx.lineWidth = 4;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.roundRect(24 + i * 22, 15 + i * 12, 464 - i * 44, 226 - i * 24, 28);
        ctx.stroke();
      }
    });
    b.package("qfn", 0.34, 0.075, 0.34, 0.16, PCB_T, 0.7, 0, {
      size: 5,
      pins: 8,
      pitch: 0.5,
      text: ["MFRC522"],
    });
    b.box(0.12, 0.09, 0.35, metal(), -0.56, PCB_T, 0.75);
    for (let i = 0; i < 5; i++) smd(b, -0.25 + i * 0.13, 0.48, "#afa284");
    marking(b, "MFRC522", 0.8, 0.14, 0, 0.068, -1.03);
  } else {
    if (bluetooth) {
      b.box(1.47, 0.035, 0.66, std("#27964a"), -0.12, PCB_T, 0);
      for (let i = 0; i < 12; i++)
        for (const z of [-0.34, 0.34])
          b.box(0.055, 0.008, 0.055, metal(), -0.8 + i * 0.115, 0.101, z);
      b.box(0.14, 0.07, 0.14, plastic("#242829"), 0.7, PCB_T, -0.28);
      b.cyl(0.035, 0.018, metal(), 0.7, 0.14, -0.28, 12);
      b.box(0.09, 0.025, 0.055, glass("#f44336", 0.9), 0.72, PCB_T, 0.3);
      marking(b, "HC-05", 0.33, 0.15, -0.03, 0.178, -0.04, "#eff4eb", 125);
    }
    b.package("qfn", esp ? 0.36 : 0.4, 0.085, 0.36, esp ? -0.02 : -0.07, PCB_T, 0, 0, {
      size: 5,
      pins: esp ? 8 : 5,
      pitch: 0.5,
      text: esp ? ["ESP8266EX"] : bluetooth ? ["BLUETOOTH"] : ["nRF24L01+"],
    });
    if (esp) chip(b, 0.25, 0.13, 0.17, -0.26, true);
    const antennaX = esp || bluetooth ? -w / 2 + 0.23 : w / 2 - 0.27;
    printSurface(b, 0.44, d * 0.78, antennaX, bluetooth ? 0.103 : 0.067, 0, (ctx) => {
      ctx.strokeStyle = "#d0bb70";
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(70, 15);
      ctx.lineTo(70, 240);
      ctx.lineTo(445, 240);
      for (let i = 0; i < 5; i++) {
        const y = 220 - i * 40;
        ctx.lineTo(i % 2 ? 445 : 150, y);
        ctx.lineTo(i % 2 ? 445 : 150, y - 25);
      }
      ctx.stroke();
    });
    if (!bluetooth) {
      b.box(0.45, 0.08, 0.16, metal("#bfc2bb"), esp ? -0.12 : -0.2, PCB_T, 0.26);
      marking(
        b,
        esp ? "ESP-01" : "16.000",
        0.4,
        0.12,
        esp ? -0.12 : -0.2,
        0.148,
        0.26,
        "#656c6b",
        105,
      );
    }
    for (let i = 0; i < 5; i++)
      smd(b, esp ? 0.21 : 0.3, -0.27 + i * 0.12, i % 2 ? "#b6a270" : "#333638");
  }
  def.pins.forEach((pin, i) => {
    const [x, y, z] = pinLocal(def, i);
    b.box(0.12, 0.1, 0.12, plastic("#171b1c"), bluetooth ? w / 2 - 0.04 : x, PCB_T, z);
    if (bluetooth) b.cylX(0.018, 0.25, metal("#cfb572"), x, y, z, 8);
    else b.box(0.025, 0.2, 0.025, metal("#cfb572"), x, 0.08, z);
    marking(
      b,
      pin.name,
      0.16,
      0.055,
      bluetooth ? w / 2 - 0.23 : x,
      0.069,
      bluetooth ? z : rfid ? z - 0.13 : z + 0.08,
      "#ebf0e8",
      130,
    );
  });
}

/** Cosmetic mask routing and solder work. These marks do not define simulation nets. */
function boardDetails(b: B, def: PartDef) {
  const board = b.boards[0];
  if (!board) return;
  const { w, d, holes } = board;
  const inside = (x: number, z: number) =>
    Math.abs(x) < w / 2 - 0.08 &&
    Math.abs(z) < d / 2 - 0.08 &&
    !holes.some(([hx, hz]) => Math.hypot(x - hx, z - hz) < 0.12);
  const anchors = def.pins
    .map((_, i) => pinLocal(def, i))
    .filter(
      ([x, , z]) =>
        Math.abs(x) < w / 2 - 0.015 &&
        Math.abs(z) < d / 2 - 0.015 &&
        !holes.some(([hx, hz]) => Math.hypot(x - hx, z - hz) < 0.08),
    );
  // Cosmetic passives occupy only unclaimed board area (never holes, connectors or labels).
  b.g.updateMatrixWorld(true);
  const occupied: THREE.Box3[] = [];
  b.g.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const box = new THREE.Box3().setFromObject(object);
    const mat = Array.isArray(object.material) ? object.material[0] : object.material;
    const isPrint = !!(mat as THREE.MeshStandardMaterial | undefined)?.map;
    if (box.max.y > PCB_T + 0.025 || isPrint) occupied.push(box.expandByScalar(0.035));
  });
  let placed = 0;
  const max = Math.min(28, Math.ceil(w * d * 2.6));
  for (let z = -d / 2 + 0.23; z < d / 2 - 0.16 && placed < max; z += 0.24) {
    for (let x = -w / 2 + 0.22; x < w / 2 - 0.15 && placed < max; x += 0.24) {
      if (
        !inside(x, z) ||
        occupied.some(
          (box) =>
            x > box.min.x - 0.055 &&
            x < box.max.x + 0.055 &&
            z > box.min.z - 0.04 &&
            z < box.max.z + 0.04,
        )
      )
        continue;
      smd(b, x, z, placed % 3 === 0 ? "#252b2d" : "#b29b7b");
      occupied.push(
        new THREE.Box3(
          new THREE.Vector3(x - 0.07, PCB_T, z - 0.055),
          new THREE.Vector3(x + 0.07, PCB_T + 0.05, z + 0.055),
        ),
      );
      placed++;
    }
  }

  const paint = (ctx: CanvasRenderingContext2D, bottom: boolean) => {
    const sx = 1024 / w,
      sz = 768 / d;
    ctx.save();
    ctx.translate(512, 384);
    ctx.scale(sx, sz);
    ctx.beginPath();
    ctx.rect(-w / 2 + 0.04, -d / 2 + 0.04, w - 0.08, d - 0.08);
    for (const [x, z] of holes) {
      ctx.moveTo(x + 0.105, z);
      ctx.arc(x, z, 0.105, 0, Math.PI * 2, true);
    }
    ctx.clip("evenodd");
    ctx.lineWidth = 0.009;
    ctx.strokeStyle = bottom ? "rgba(119,190,145,.72)" : "rgba(104,181,167,.32)";
    anchors.slice(0, 48).forEach(([x, , z], i) => {
      const target = b.chips[i % Math.max(1, b.chips.length)];
      const tx = target?.x ?? x * 0.58,
        tz = target?.z ?? z * 0.5;
      const mx = x + (tx - x) * 0.4,
        mz = z + (tz - z) * 0.4;
      ctx.beginPath();
      ctx.moveTo(x, z);
      ctx.lineTo(mx, z);
      ctx.lineTo(mx + (tz - z) * 0.14, mz);
      ctx.lineTo(tx, tz);
      ctx.stroke();
    });
    const points: [number, number][] = [];
    for (let z = -d / 2 + 0.16; z < d / 2 - 0.1; z += 0.28)
      for (let x = -w / 2 + 0.16; x < w / 2 - 0.1; x += 0.31) {
        if (
          !inside(x, z) ||
          b.chips.some(
            (c) => Math.abs(x - c.x) < c.w / 2 + 0.12 && Math.abs(z - c.z) < c.d / 2 + 0.12,
          )
        )
          continue;
        points.push([x, z]);
      }
    ctx.strokeStyle = "rgba(187,202,170,.55)";
    ctx.lineWidth = 0.008;
    points
      .filter((_, i) => i % 3 === 0)
      .slice(0, 55)
      .forEach(([x, z]) => {
        ctx.beginPath();
        ctx.arc(x, z, 0.013, 0, Math.PI * 2);
        ctx.stroke();
      });
    ctx.restore();
  };
  printSurface(b, w, d, 0, PCB_T + 0.001, 0, (ctx) => paint(ctx, false), [1024, 768]);
  const start = b.g.children.length;
  printSurface(
    b,
    w,
    d,
    0,
    -0.002,
    0,
    (ctx) => {
      // Reverse the canvas Z direction when the plane faces down.
      ctx.translate(0, 768);
      ctx.scale(1, -1);
      paint(ctx, true);
      ctx.fillStyle = "#d9e3d8";
      ctx.textAlign = "center";
      ctx.font = "24px Arial";
      ctx.fillText(def.name, 512, 384, 700);
    },
    [1024, 768],
  );
  const underside = b.g.children[start];
  if (underside) underside.rotation.x = Math.PI / 2;
  // Physical solder fillets and trimmed tails remain visible at grazing angles.
  // Cosmetic pads/routes are deliberately independent of the electrical netlist.
  const solder = metal("#d6dcda");
  const copper = metal("#b8a76b");
  for (const [x, , z] of anchors) {
    b.add(
      new THREE.TorusGeometry(0.047, 0.009, 8, 20),
      copper,
      [x, -0.005, z],
      [Math.PI / 2, 0, 0],
    );
    b.add(new THREE.CylinderGeometry(0.044, 0.019, 0.028, 16), solder, [x, -0.021, z]);
    b.box(0.022, 0.046, 0.022, solder, x, -0.066, z);
  }
  // Plated vias have an actual dark bore, rather than a painted silver dot.
  let viaCount = 0;
  for (let z = -d / 2 + 0.19; z < d / 2 - 0.17; z += 0.29) {
    for (let x = -w / 2 + 0.19; x < w / 2 - 0.17; x += 0.33) {
      if (!inside(x, z) || anchors.some(([px, , pz]) => Math.hypot(px - x, pz - z) < 0.12))
        continue;
      if (++viaCount % 3 !== 0) continue;
      b.add(
        new THREE.TorusGeometry(0.017, 0.005, 6, 12),
        copper,
        [x, -0.004, z],
        [Math.PI / 2, 0, 0],
      );
    }
  }
  // Mounting-hole annuli are visible on both faces of the laminate.
  for (const [x, z] of holes) {
    b.add(
      new THREE.TorusGeometry(0.095, 0.012, 8, 24),
      copper,
      [x, -0.006, z],
      [Math.PI / 2, 0, 0],
    );
  }
}

/** Merge opaque static geometry by material; moving demo pieces and glass stay separate. */
function batchStaticMeshes(root: THREE.Group) {
  root.updateMatrixWorld(true);
  const buckets = new Map<string, { material: THREE.Material; meshes: THREE.Mesh[] }>();
  root.traverse((object) => {
    if (
      !(object instanceof THREE.Mesh) ||
      object instanceof THREE.InstancedMesh ||
      Array.isArray(object.material)
    )
      return;
    let ancestor: THREE.Object3D | null = object;
    while (ancestor && ancestor !== root) {
      if (ancestor.name.startsWith("demo-")) return;
      ancestor = ancestor.parent;
    }
    const m = object.material as THREE.MeshStandardMaterial & THREE.MeshPhysicalMaterial;
    if (m.transparent || m.map || m.bumpMap || m.normalMap || m.roughnessMap) return;
    const key = JSON.stringify([
      m.type,
      m.color?.getHex(),
      m.emissive?.getHex(),
      m.emissiveIntensity,
      m.roughness,
      m.metalness,
      m.side,
      m.opacity,
      m.depthWrite,
      m.depthTest,
      m.visible,
      m.wireframe,
      m.flatShading,
      m.transmission,
      m.ior,
      object.castShadow,
      object.receiveShadow,
    ]);
    const bucket = buckets.get(key) ?? { material: m, meshes: [] };
    bucket.meshes.push(object);
    buckets.set(key, bucket);
  });
  for (const { material, meshes } of buckets.values()) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map((mesh) => {
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const key of Object.keys(geometry.attributes))
        if (!["position", "normal", "uv"].includes(key)) geometry.deleteAttribute(key);
      if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
      if (!geometry.getAttribute("uv"))
        geometry.setAttribute(
          "uv",
          new THREE.Float32BufferAttribute(
            new Float32Array(geometry.getAttribute("position").count * 2),
            2,
          ),
        );
      geometry.clearGroups();
      geometry.applyMatrix4(mesh.matrixWorld);
      return geometry;
    });
    const geometry = mergeGeometries(geometries, false);
    geometries.forEach((g) => g.dispose());
    if (!geometry) continue;
    const merged = new THREE.Mesh(geometry, material);
    merged.castShadow = meshes[0]!.castShadow;
    merged.receiveShadow = meshes[0]!.receiveShadow;
    merged.raycast = () => {};
    meshes.forEach((mesh) => {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    });
    root.add(merged);
  }
}

export function buildModel(def: PartDef): THREE.Group {
  if (def.id.startsWith("generated-")) return buildGeneratedCatalogModel(def);
  if (def.id === "soyo-sy42sth38-1684a") return buildSoyoBipolar();
  const b = new B();
  switch (def.category) {
    case "Microcontrollers":
      microcontroller(b, def);
      break;
    case "Sensors":
      sensor(b, def);
      break;
    case "Actuators":
      actuator(b, def);
      break;
    case "Displays & LEDs":
      display(b, def);
      break;
    case "Motor Drivers":
      actuator(b, def);
      break;
    case "Wireless":
      wireless(b, def);
      break;
    case "Passive & Input":
      if (def.id === "potentiometer") sensor(b, def);
      else passive(b, def);
      break;
    default:
      passive(b, def);
  }
  boardDetails(b, def);
  batchStaticMeshes(b.g);
  return b.g;
}
