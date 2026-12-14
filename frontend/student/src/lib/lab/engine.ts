import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  CATALOG_MAP,
  placedDefinition,
  PIN_COLORS,
  isLeaded,
  pinLocal,
  type PartDef,
} from "./catalog";
import { buildModel } from "./models";
import { wireRadius, type CircuitData, type PinRef, type Wire } from "./types";

export type Selection = { kind: "part" | "wire"; id: string } | null;

export interface EngineCallbacks {
  onSelect: (s: Selection) => void;
  onWireStart?: (pin: PinRef | null) => void;
  onMovePart: (id: string, x: number, z: number) => void;
  onConnect: (from: PinRef, to: PinRef) => void;
  onPinInfo: (info: { ref: PinRef; x: number; y: number; compact?: boolean } | null) => void;
  onDropPart: (type: string, x: number, z: number) => void;
  onWireCtrl: (id: string, ctrl: [number, number]) => void;
}

interface PartObj {
  group: THREE.Group;
  type: string;
  pins: THREE.Mesh[];
  body: THREE.Mesh;
}

type Mode =
  | { m: "idle" }
  | { m: "orbit"; sx: number; sy: number; azimuth: number; polar: number; moved: boolean }
  | { m: "pan"; sx: number; sy: number; target: THREE.Vector3; moved: boolean }
  | { m: "drag"; id: string; off: THREE.Vector2; moved: boolean; sx: number; sy: number }
  | { m: "wire"; from: PinRef; start: THREE.Vector3; sx: number; sy: number; moved: boolean }
  | { m: "ctrl"; id: string; original: [number, number] | undefined };

const CAM_OFFSET = new THREE.Vector3(-5, 5.4, 6.8);
const VIEW = 14;

export class LabEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private target = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private parts = new Map<string, PartObj>();
  private wireGroup = new THREE.Group();
  private wireMeshes = new Map<string, THREE.Mesh>();
  private draftWireRadius = 0.045;
  private grid: THREE.GridHelper;
  private floorMesh: THREE.Mesh | null = null;
  private underside = false;
  private azimuth = Math.atan2(CAM_OFFSET.x, CAM_OFFSET.z);
  private polar = Math.acos(CAM_OFFSET.y / CAM_OFFSET.length());
  private orbitOnly = false;
  private gridEnabled = true;
  private handle: THREE.Mesh;
  private preview: THREE.Mesh | null = null;
  private data: CircuitData = { parts: [], wires: [] };
  private selection: Selection = null;
  private flagged = new Set<string>();
  private electricalWires = new Map<string, string>();
  private electricalParts = new Map<string, string>();
  private electricalPins = new Map<string, string>();
  private destinationHints = new Map<string, string>();
  private electricalMarkers = new THREE.Group();
  private correctionPreview = new THREE.Group();
  private snap = true;
  private mode: Mode = { m: "idle" };
  private dirty = true;
  private raf = 0;
  private ro: ResizeObserver;
  private pinLabelCache = new Map<string, THREE.Texture>();
  private hoverPin: THREE.Mesh | null = null;
  private touches = new Map<number, { x: number; y: number }>();
  private pinchDistance = 0;

  constructor(
    private el: HTMLElement,
    private cb: EngineCallbacks,
    private options: { thumbnail?: boolean } = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(this.options.thumbnail ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    el.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    this.scene.background = new THREE.Color("#89979f");
    if (!this.options.thumbnail) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.7;
      pmrem.dispose();
    }

    // lights
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#9eaeb4", 1.4));
    const sun = new THREE.DirectionalLight("#fff5e5", 2.9);
    sun.position.set(-3, 7, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(
      this.options.thumbnail ? 512 : 2048,
      this.options.thumbnail ? 512 : 2048,
    );
    sun.shadow.radius = 6;
    sun.shadow.bias = -0.0005;
    const s = sun.shadow.camera;
    s.left = s.bottom = -25;
    s.right = s.top = 25;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight("#c5d8ff", 0.45);
    fill.position.set(4, 3, -3);
    this.scene.add(fill);

    // ground mat
    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: "#89979f", roughness: 1 }),
    );
    this.floorMesh = groundMesh;
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = -0.19;
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    this.grid = new THREE.GridHelper(200, 400, "#a6b4bc", "#a0aeb7");
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.65;
    this.grid.position.y = -0.185;
    this.scene.add(this.grid);
    this.scene.add(this.wireGroup);

    this.handle = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 12),
      new THREE.MeshStandardMaterial({
        color: "#0d9488",
        emissive: "#0d9488",
        emissiveIntensity: 0.4,
      }),
    );
    this.handle.visible = false;
    this.scene.add(this.handle);

    this.resetView();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();

    const c = this.renderer.domElement;
    c.style.touchAction = "none";
    c.addEventListener("pointerdown", this.down);
    window.addEventListener("pointermove", this.move);
    window.addEventListener("pointerup", this.up);
    window.addEventListener("pointercancel", this.cancel);
    c.addEventListener("wheel", this.wheel, { passive: false });
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("dragover", this.dragOver);
    el.addEventListener("drop", this.drop);

    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (this.dirty) {
        this.dirty = false;
        this.renderer.render(this.scene, this.camera);
      }
    };
    if (!this.options.thumbnail) loop();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    window.removeEventListener("pointermove", this.move);
    window.removeEventListener("pointerup", this.up);
    window.removeEventListener("pointercancel", this.cancel);
    this.el.removeEventListener("dragover", this.dragOver);
    this.el.removeEventListener("drop", this.drop);
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material as THREE.Material | THREE.Material[];
        (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
      }
    });
    this.pinLabelCache.forEach((t) => t.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  captureThumbnail() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/webp", 0.82);
  }
  // ---------- public API
  setData(data: CircuitData, selection: Selection, flagged: Set<string>) {
    const firstScene = this.parts.size === 0;
    this.data = data;
    this.selection = selection;
    this.flagged = flagged;
    this.syncParts();
    this.syncWires();
    this.dirty = true;
    if (firstScene && !this.options.thumbnail) {
      if (this.parts.size) this.fitCircuit();
      this.renderer.render(this.scene, this.camera);
    }
  }
  setDraftWireRadius(value: number) {
    this.draftWireRadius = value;
  }
  setGrid(v: boolean) {
    this.gridEnabled = v;
    this.grid.visible = v && !this.underside;
    this.dirty = true;
  }
  setSnap(v: boolean) {
    this.snap = v;
  }
  zoom(f: number) {
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * f, 0.3, 5);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }
  /** Camera-only movement in screen axes, scaled to the current visible area. */
  panView(horizontal: number, vertical: number) {
    this.camera.updateMatrixWorld();
    const width = (this.camera.right - this.camera.left) / this.camera.zoom;
    const height = (this.camera.top - this.camera.bottom) / this.camera.zoom;
    this.target
      .addScaledVector(
        new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0),
        horizontal * width * 0.12,
      )
      .addScaledVector(
        new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1),
        vertical * height * 0.12,
      );
    this.updateCamera();
  }
  focusSelection() {
    const selected =
      this.selection?.kind === "part" ? this.parts.get(this.selection.id) : undefined;
    if (!selected) return;
    const bounds = new THREE.Box3().setFromObject(selected.group);
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    this.target.copy(sphere.center);
    this.camera.zoom = THREE.MathUtils.clamp(VIEW / Math.max(sphere.radius * 2.6, 0.8), 0.3, 12);
    this.updateCamera();
  }
  private fitCircuit() {
    const bounds = new THREE.Box3();
    for (const part of this.parts.values()) bounds.expandByObject(part.group);
    if (bounds.isEmpty()) return;
    bounds.union(new THREE.Box3().setFromObject(this.wireGroup));
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const aspect = Math.max(0.2, this.el.clientWidth / Math.max(1, this.el.clientHeight));
    this.target.copy(sphere.center);
    this.camera.zoom = THREE.MathUtils.clamp(
      (VIEW * Math.min(1, aspect)) / Math.max(sphere.radius * 2.7, 1),
      0.3,
      5,
    );
    this.updateCamera();
  }
  setCameraMode(rotate: boolean) {
    this.orbitOnly = rotate;
    this.mode = { m: "idle" };
  }
  viewSide(side: "top" | "bottom") {
    this.underside = side === "bottom";
    const top = Math.acos(CAM_OFFSET.y / CAM_OFFSET.length());
    this.polar = this.underside ? Math.PI - top : top;
    if (this.floorMesh) this.floorMesh.visible = !this.underside;
    this.grid.visible = this.gridEnabled && !this.underside;
    this.updateCamera();
  }
  resetView() {
    this.azimuth = Math.atan2(CAM_OFFSET.x, CAM_OFFSET.z);
    this.viewSide("top");
    this.target.set(0, 0, 0);
    this.camera.zoom = 1;
    if (this.parts.size) this.fitCircuit();
    this.updateCamera();
  }

  // ---------- scene sync
  /** Engraved connector legend, printed lengthwise so even closely spaced headers have a name. */
  private pinLabel(name: string, printed = false) {
    const key = `${printed ? "ink" : "tag"}:${name}`;
    const cached = this.pinLabelCache.get(key);
    if (cached) return cached;
    const cv = document.createElement("canvas");
    cv.width = 128;
    cv.height = 384;
    const g = cv.getContext("2d");
    if (!g) return null;
    g.clearRect(0, 0, cv.width, cv.height);
    g.save();
    g.translate(cv.width / 2, cv.height / 2);
    g.rotate(-Math.PI / 2);
    g.fillStyle = printed ? "#ffffff" : "#172c30";
    let size = 83;
    do {
      g.font = `bold ${size}px Arial, sans-serif`;
      if (g.measureText(name).width <= 340) break;
      size -= 3;
    } while (size > 28);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(name, 0, 0);
    g.restore();
    const texture = new THREE.CanvasTexture(cv);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    this.pinLabelCache.set(key, texture);
    return texture;
  }

  private buildPart(id: string, type: string): PartObj {
    const placed = this.data.parts.find((p) => p.id === id)!;
    const def = placedDefinition(placed);
    const group = new THREE.Group();
    group.userData = { partId: id };
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(def.w, def.h, def.d),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    body.position.y = def.h / 2;
    body.userData = { partId: id };
    group.add(body);
    const visual = buildModel(def);
    group.add(visual);
    const pinHeights = visual.userData["pinHeights"] as number[] | undefined;
    const pinPositions = visual.userData["pinPositions"] as [number, number, number][] | undefined;
    const visualBounds = new THREE.Box3().setFromObject(visual);
    const visualSize = visualBounds.getSize(new THREE.Vector3());
    const visualCentre = visualBounds.getCenter(new THREE.Vector3());
    body.geometry.dispose();
    body.geometry = new THREE.BoxGeometry(visualSize.x, visualSize.y, visualSize.z);
    body.position.copy(visualCentre);

    const pins: THREE.Mesh[] = [];
    const header = new THREE.BoxGeometry(0.045, 0.14, 0.045);
    const detailedHeader = [
      "s-60-12",
      "raspberry-pi-4",
      "esp32",
      "esp8266",
      "arduino-nano",
      "arduino-mega",
      "dht11",
      "dht22",
      "hc-sr04",
      "pir",
      "mpu6050",
      "bmp280",
      "ir-obstacle",
      "flame",
      "mq2",
      "soil",
      "water-level",
      "ldr",
      "sg90",
      "mg995",
      "dc-motor",
      "stepper",
      "buzzer",
      "relay",
      "relay-2",
      "relay-8",
      "water-pump",
      "oled",
      "lcd-i2c",
      "lcd-1602",
      "seven-seg",
      "l298n",
      "tb6600",
      "uln2003",
      "esp8266-module",
      "rfid-rc522",
      "hc05",
      "nrf24l01",
      "breadboard",
      "breadboard-400",
    ].includes(def.id);
    const headGeo = new THREE.SphereGeometry(detailedHeader ? 0.045 : 0.07, 14, 10);
    // Undocumented terminals keep a small grey marker; documented ones behave like the
    // built-in detailed parts (the drawn terminal is visible, the target is not).
    const generatedHeadGeo = new THREE.SphereGeometry(0.04, 14, 10);
    const nameBacking = new THREE.MeshBasicMaterial({ color: "#f7faf9", side: THREE.DoubleSide });
    const rowCount = def.pins.length > 8 ? Math.ceil(def.pins.length / 2) : def.pins.length;
    const labelWidth = Math.min(0.24, ((def.w - 0.3) / Math.max(rowCount - 1, 1)) * 0.82);
    const labelDepth = 0.65;
    const uno = def.id === "arduino-uno";
    // Generated parts: the target sits exactly on the terminal's attachment point.
    const generated = def.id.startsWith("generated-");
    const engineered = generated && def.geometry === "engineered";

    def.pins.forEach((p, i) => {
      const [x, originalY, z] = pinPositions?.[i] ?? pinLocal(def, i);
      const y = pinHeights?.[i] ?? originalY;
      const post = new THREE.Mesh(
        header,
        new THREE.MeshStandardMaterial({ color: "#c9a227", metalness: 0.8, roughness: 0.3 }),
      );
      post.position.set(x, generated ? y - 0.07 : y + 0.04, z);
      post.raycast = () => {};
      // An engineered model already draws this terminal at the same position.
      if (uno || detailedHeader || engineered) post.visible = false;
      group.add(post);
      const colour = generated && p.unverified ? "#9aa1a6" : PIN_COLORS[p.kind];
      const head = new THREE.Mesh(
        generated ? generatedHeadGeo : headGeo,
        new THREE.MeshStandardMaterial({
          color: colour,
          roughness: 0.35,
          emissive: colour,
          emissiveIntensity: 0.15,
        }),
      );
      head.position.set(x, pinHeights?.[i] ?? (detailedHeader || generated ? y : y + 0.11), z);
      head.userData = { partId: id, pin: i, ...(p.id ? { pinId: p.id } : {}) };
      head.castShadow = true;
      if (uno || detailedHeader || (engineered && !p.unverified)) {
        // The physical black socket remains visible; this invisible target keeps wiring unchanged.
        (head as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material =
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
        head.castShadow = false;
      }
      group.add(head);
      pins.push(head);

      // Dense 2x20 GPIO header: physical gold posts stay visible; hover opens
      // the numbered pin information instead of overlapping forty paper labels.
      if (detailedHeader) return;
    });

    // selection outline
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(
        new THREE.BoxGeometry(visualSize.x + 0.12, visualSize.y + 0.06, visualSize.z + 0.12),
      ),
      new THREE.LineBasicMaterial({ color: "#0d9488" }),
    );
    outline.position.copy(visualCentre);
    outline.visible = false;
    outline.name = "outline";
    outline.raycast = () => {};
    group.add(outline);

    this.scene.add(group);
    return { group, type, pins, body };
  }

  private disposeObj(o: THREE.Object3D) {
    const maps = new Set<THREE.Texture>();
    const labelMaps = new Set(this.pinLabelCache.values());
    o.traverse((c) => {
      if (c instanceof THREE.Mesh || c instanceof THREE.LineSegments) {
        c.geometry.dispose();
        const materials = Array.isArray(c.material) ? c.material : [c.material];
        materials.forEach((material) => {
          for (const value of Object.values(material))
            if (value instanceof THREE.Texture && !labelMaps.has(value)) maps.add(value);
          material.dispose();
        });
      }
    });
    maps.forEach((map) => map.dispose());
    o.removeFromParent();
  }

  private syncParts() {
    const ids = new Set(this.data.parts.map((p) => p.id));
    for (const [id, obj] of this.parts) {
      if (!ids.has(id)) {
        this.disposeObj(obj.group);
        this.parts.delete(id);
      }
    }
    for (const p of this.data.parts) {
      if (!CATALOG_MAP[p.type]) continue;
      let obj = this.parts.get(p.id);
      const settingsKey = JSON.stringify([p.voltage, p.resistance, p.enabled]);
      if (!obj || obj.type !== p.type || obj.group.userData["settingsKey"] !== settingsKey) {
        if (obj) this.disposeObj(obj.group);
        obj = this.buildPart(p.id, p.type);
        obj.group.userData["settingsKey"] = settingsKey;
        this.parts.set(p.id, obj);
      }
      obj.group.position.set(p.x, 0, p.z);
      obj.group.rotation.y = (-p.rot * Math.PI) / 2;
      const sel = this.selection?.kind === "part" && this.selection.id === p.id;
      const outline = obj.group.getObjectByName("outline") as THREE.LineSegments;
      outline.visible = sel || this.flagged.has(p.id) || this.electricalParts.has(p.id);
      (outline.material as THREE.LineBasicMaterial).color.set(
        this.electricalParts.get(p.id) || (sel ? "#0d9488" : "#e5484d"),
      );
      obj.pins.forEach((pin, index) => {
        const material = pin.material as THREE.MeshStandardMaterial;
        if (material.emissive)
          material.emissive.set(
            this.electricalPins.get(p.id + ":" + CATALOG_MAP[p.type]?.pins[index]?.name) ||
              "#000000",
          );
      });
      obj.group.updateMatrixWorld(true);
    }
  }

  setDestinationHints(pins: Map<string, string>) {
    this.destinationHints = pins;
    this.refreshElectricalMarkers();
    this.dirty = true;
  }
  private refreshElectricalMarkers() {
    if (!this.electricalMarkers.parent) this.scene.add(this.electricalMarkers);
    for (const child of [...this.electricalMarkers.children]) this.disposeObj(child);
    this.electricalMarkers.clear();
    const entries = new Map([...this.destinationHints, ...this.electricalPins]);
    let count = 0;
    for (const [key, color] of entries) {
      if (++count > 160) break;
      const split = key.lastIndexOf(":");
      const id = key.slice(0, split),
        name = key.slice(split + 1);
      const p = this.data.parts.find((p) => p.id === id);
      const index = p ? CATALOG_MAP[p.type]?.pins.findIndex((p) => p.name === name) : -1;
      if (index === undefined || index < 0) continue;
      const point = this.pinWorld({ partId: id, pin: index });
      if (!point) continue;
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(0.075, 8, 6),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthTest: false }),
      );
      marker.position.copy(point);
      marker.renderOrder = 20;
      this.electricalMarkers.add(marker);
    }
  }
  setElectricalHighlights(
    wires: Map<string, string>,
    parts: Map<string, string>,
    pins: Map<string, string>,
  ) {
    this.electricalWires = wires;
    this.electricalParts = parts;
    this.electricalPins = pins;
    for (const [id, mesh] of this.wireMeshes) {
      const m = mesh.material as THREE.MeshStandardMaterial;
      m.emissive.set(wires.get(id) || "#000000");
    }
    this.syncParts();
    this.refreshElectricalMarkers();
    this.dirty = true;
  }
  previewConnection(from: PinRef | null, to: PinRef | null) {
    if (!this.correctionPreview.parent) this.scene.add(this.correctionPreview);
    for (const child of [...this.correctionPreview.children]) this.disposeObj(child);
    this.correctionPreview.clear();
    const a = from ? this.pinWorld(from) : null,
      b = to ? this.pinWorld(to) : null;
    if (a && b) {
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(this.curveFor(a, b).getPoints(60)),
        new THREE.LineDashedMaterial({
          color: "#3980b1",
          dashSize: 0.12,
          gapSize: 0.08,
          depthTest: false,
        }),
      );
      line.computeLineDistances();
      line.renderOrder = 25;
      this.correctionPreview.add(line);
    }
    this.dirty = true;
  }
  partScreenPoint(id: string) {
    const part = this.parts.get(id);
    if (!part) return null;
    const p = part.group.position.clone().project(this.camera);
    return {
      x: ((p.x + 1) * this.el.clientWidth) / 2,
      y: ((1 - p.y) * this.el.clientHeight) / 2,
      visible: Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z >= -1 && p.z <= 1,
    };
  }
  namedPinScreenPoint(id: string, name: string) {
    const part = this.data.parts.find((p) => p.id === id);
    const index = part ? CATALOG_MAP[part.type]?.pins.findIndex((p) => p.name === name) : -1;
    return index !== undefined && index >= 0
      ? this.connectionScreenPoint({ partId: id, pin: index })
      : null;
  }
  connectionScreenPoint(ref: PinRef) {
    const point = this.pinWorld(ref);
    if (!point) return null;
    this.camera.updateMatrixWorld();
    point.project(this.camera);
    const width = this.el.clientWidth,
      height = this.el.clientHeight;
    return {
      x: ((point.x + 1) * width) / 2,
      y: ((1 - point.y) * height) / 2,
      width,
      height,
      visible: point.z >= -1 && point.z <= 1 && Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1,
    };
  }
  private pinWorld(ref: PinRef) {
    const obj = this.parts.get(ref.partId);
    const pin = obj?.pins[ref.pin];
    if (!pin) return null;
    return pin.getWorldPosition(new THREE.Vector3());
  }

  private curveFor(a: THREE.Vector3, b: THREE.Vector3, ctrl?: [number, number]) {
    const dist = a.distanceTo(b);
    const lift = Math.min(1.6, 0.35 + dist * 0.12);
    const mid = ctrl
      ? new THREE.Vector3(ctrl[0], 0, ctrl[1])
      : a.clone().add(b).multiplyScalar(0.5);
    mid.y = Math.max(a.y, b.y) + lift;
    return new THREE.CatmullRomCurve3(
      [
        a,
        a.clone().add(new THREE.Vector3(0, lift * 0.5, 0)),
        mid,
        b.clone().add(new THREE.Vector3(0, lift * 0.5, 0)),
        b,
      ],
      false,
      "centripetal",
    );
  }

  private syncWires(only?: string) {
    const alive = new Set(this.data.wires.map((w) => w.id));
    for (const [id, m] of this.wireMeshes) {
      if (!alive.has(id)) {
        this.disposeObj(m);
        this.wireMeshes.delete(id);
      }
    }
    this.handle.visible = false;
    for (const w of this.data.wires) {
      if (only && w.from.partId !== only && w.to.partId !== only) continue;
      this.buildWire(w);
    }
  }

  private buildWire(w: Wire) {
    const a = this.pinWorld(w.from);
    const b = this.pinWorld(w.to);
    const old = this.wireMeshes.get(w.id);
    if (!a || !b) {
      if (old) this.disposeObj(old);
      this.wireMeshes.delete(w.id);
      return;
    }
    const curve = this.curveFor(a, b, w.ctrl);
    const geo = new THREE.TubeGeometry(curve, 48, wireRadius(w.type, w.gauge), 8, false);
    const sel = this.selection?.kind === "wire" && this.selection.id === w.id;
    if (old) {
      old.geometry.dispose();
      old.geometry = geo;
      const m = old.material as THREE.MeshStandardMaterial;
      m.color.set(w.color);
      m.emissive.set(this.electricalWires.get(w.id) || (sel ? "#14b8a6" : "#000000"));
    } else {
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color: w.color,
          roughness: 0.45,
          emissive: this.electricalWires.get(w.id) || (sel ? "#14b8a6" : "#000000"),
          emissiveIntensity: 0.6,
        }),
      );
      mesh.castShadow = true;
      mesh.userData = { wireId: w.id };
      this.wireGroup.add(mesh);
      this.wireMeshes.set(w.id, mesh);
    }
    if (sel) {
      this.handle.position.copy(curve.getPoint(0.5));
      this.handle.visible = true;
    }
  }

  // ---------- camera
  private resize() {
    const { clientWidth: w, clientHeight: h } = this.el;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    const aspect = w / h;
    this.camera.left = -VIEW * aspect * 0.5;
    this.camera.right = VIEW * aspect * 0.5;
    this.camera.top = VIEW * 0.5;
    this.camera.bottom = -VIEW * 0.5;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }
  private updateCamera() {
    const radius = CAM_OFFSET.length();
    this.camera.position
      .copy(this.target)
      .add(
        new THREE.Vector3(
          Math.sin(this.polar) * Math.sin(this.azimuth) * radius,
          Math.cos(this.polar) * radius,
          Math.sin(this.polar) * Math.cos(this.azimuth) * radius,
        ),
      );
    this.underside = this.polar > Math.PI / 2;
    if (this.floorMesh) this.floorMesh.visible = !this.underside;
    this.grid.visible = this.gridEnabled && !this.underside;
    this.camera.lookAt(this.target);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  // ---------- input
  private setNdc(e: { clientX: number; clientY: number }) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
    this.ray.setFromCamera(this.ndc, this.camera);
  }
  private groundPoint(e: { clientX: number; clientY: number }) {
    this.setNdc(e);
    return this.ray.ray.intersectPlane(this.ground, new THREE.Vector3());
  }
  private hitPin(): THREE.Mesh | null {
    const pins = [...this.parts.values()].flatMap((p) => p.pins);
    const h = this.ray.intersectObjects(pins, false)[0];
    return (h?.object as THREE.Mesh) ?? null;
  }
  private snapV(v: number) {
    return this.snap ? Math.round(v * 4) / 4 : v;
  }

  private down = (e: PointerEvent) => {
    if (e.pointerType === "touch") {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size >= 2) {
        this.cancelGesture();
        const [a, b] = [...this.touches.values()];
        this.pinchDistance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        return;
      }
    }
    this.setNdc(e);
    this.cb.onPinInfo(null);
    const panBtn = e.button === 1 || e.button === 2;
    if (!panBtn && (this.orbitOnly || e.shiftKey)) {
      this.mode = {
        m: "orbit",
        sx: e.clientX,
        sy: e.clientY,
        azimuth: this.azimuth,
        polar: this.polar,
        moved: false,
      };
      return;
    }
    if (!panBtn) {
      if (
        this.handle.visible &&
        this.ray.intersectObject(this.handle).length &&
        this.selection?.kind === "wire"
      ) {
        const ctrl = this.data.wires.find((wire) => wire.id === this.selection?.id)?.ctrl;
        this.mode = { m: "ctrl", id: this.selection.id, original: ctrl ? [...ctrl] : undefined };
        return;
      }
      const pin = this.hitPin();
      if (pin) {
        const ref = pin.userData as PinRef;
        this.cb.onWireStart?.({ partId: ref.partId, pin: ref.pin });
        this.mode = {
          m: "wire",
          from: { partId: ref.partId, pin: ref.pin, ...(ref.pinId ? { pinId: ref.pinId } : {}) },
          start: pin.getWorldPosition(new THREE.Vector3()),
          sx: e.clientX,
          sy: e.clientY,
          moved: false,
        };
        return;
      }
      const bodies = [...this.parts.values()].map((p) => p.body);
      const bh = this.ray.intersectObjects(bodies, false)[0];
      const wireHit = this.ray.intersectObjects([...this.wireMeshes.values()], false)[0];
      if (wireHit && (!bh || wireHit.distance < bh.distance)) {
        this.cb.onSelect({ kind: "wire", id: wireHit.object.userData["wireId"] });
        this.mode = { m: "idle" };
        return;
      }
      if (bh) {
        const id = bh.object.userData["partId"] as string;
        const gp = this.groundPoint(e);
        if (!gp) {
          this.cb.onSelect({ kind: "part", id });
          return;
        }
        const obj = this.parts.get(id)!;
        this.mode = {
          m: "drag",
          id,
          off: new THREE.Vector2(obj.group.position.x - gp.x, obj.group.position.z - gp.z),
          moved: false,
          sx: e.clientX,
          sy: e.clientY,
        };
        this.cb.onSelect({ kind: "part", id });
        return;
      }
      const wh = this.ray.intersectObjects([...this.wireMeshes.values()], false)[0];
      if (wh) {
        this.cb.onSelect({ kind: "wire", id: wh.object.userData["wireId"] });
        this.mode = { m: "idle" };
        return;
      }
    }
    if (!panBtn) {
      this.mode = {
        m: "orbit",
        sx: e.clientX,
        sy: e.clientY,
        azimuth: this.azimuth,
        polar: this.polar,
        moved: false,
      };
      return;
    }
    this.mode = {
      m: "pan",
      sx: e.clientX,
      sy: e.clientY,
      target: this.target.clone(),
      moved: false,
    };
  };

  private move = (e: PointerEvent) => {
    if (e.pointerType === "touch" && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size >= 2) {
        const [a, b] = [...this.touches.values()];
        const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (this.pinchDistance > 0 && distance > 0) this.zoom(distance / this.pinchDistance);
        this.pinchDistance = distance;
        return;
      }
      if (this.pinchDistance) return;
    }
    const md = this.mode;
    if (md.m === "idle") {
      if (e.target !== this.renderer.domElement) {
        if (this.hoverPin) {
          this.hoverPin.scale.setScalar(1);
          this.hoverPin = null;
          this.dirty = true;
          this.cb.onPinInfo(null);
        }
        return;
      }
      this.setNdc(e);
      const pin = this.hitPin();
      if (pin !== this.hoverPin) {
        if (this.hoverPin) this.hoverPin.scale.setScalar(1);
        if (pin) pin.scale.setScalar(1.45);
        this.hoverPin = pin;
        this.dirty = true;
      }
      const overBody =
        !pin &&
        this.ray.intersectObjects(
          [...this.parts.values()].map((p) => p.body),
          false,
        ).length > 0;
      this.renderer.domElement.style.cursor = pin ? "crosshair" : overBody ? "grab" : "default";
      if (pin) {
        const ref = pin.userData as PinRef;
        this.cb.onPinInfo({
          ref: { partId: ref.partId, pin: ref.pin },
          x: e.clientX,
          y: e.clientY,
          compact: true,
        });
      } else {
        this.cb.onPinInfo(null);
      }
      return;
    }
    if (md.m === "orbit") {
      const dx = e.clientX - md.sx,
        dy = e.clientY - md.sy;
      md.moved = md.moved || Math.abs(dx) + Math.abs(dy) > 3;
      this.azimuth = md.azimuth - dx * 0.008;
      this.polar = THREE.MathUtils.clamp(md.polar - dy * 0.008, 0.06, Math.PI - 0.06);
      this.updateCamera();
      return;
    }
    if (md.m === "pan") {
      const dx = e.clientX - md.sx;
      const dy = e.clientY - md.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) md.moved = true;
      const r = this.renderer.domElement.getBoundingClientRect();
      const unitsPerPx = (this.camera.right - this.camera.left) / this.camera.zoom / r.width;
      const right = new THREE.Vector3()
        .setFromMatrixColumn(this.camera.matrixWorld, 0)
        .setY(0)
        .normalize();
      const fwd = new THREE.Vector3()
        .setFromMatrixColumn(this.camera.matrixWorld, 1)
        .setY(0)
        .normalize();
      this.target
        .copy(md.target)
        .addScaledVector(right, -dx * unitsPerPx)
        .addScaledVector(fwd, dy * unitsPerPx * 1.35);
      this.updateCamera();
      return;
    }
    const gp = this.groundPoint(e);
    if (!gp) return;
    if (md.m === "drag") {
      if (Math.abs(e.clientX - md.sx) + Math.abs(e.clientY - md.sy) > 3) md.moved = true;
      if (!md.moved) return;
      const obj = this.parts.get(md.id)!;
      obj.group.position.set(this.snapV(gp.x + md.off.x), 0, this.snapV(gp.z + md.off.y));
      obj.group.updateMatrixWorld(true);
      this.renderer.domElement.style.cursor = "grabbing";
      this.syncWires(md.id);
      this.dirty = true;
    } else if (md.m === "wire") {
      if (Math.abs(e.clientX - md.sx) + Math.abs(e.clientY - md.sy) > 4) md.moved = true;
      if (!md.moved) return;
      this.setNdc(e);
      const over = this.hitPin();
      const end = over ? over.getWorldPosition(new THREE.Vector3()) : gp.setY(0.3);
      const geo = new THREE.TubeGeometry(
        this.curveFor(md.start, end),
        32,
        this.draftWireRadius,
        8,
        false,
      );
      if (!this.preview) {
        this.preview = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({ color: "#14b8a6", transparent: true, opacity: 0.75 }),
        );
        this.scene.add(this.preview);
      } else {
        this.preview.geometry.dispose();
        this.preview.geometry = geo;
      }
      this.dirty = true;
    } else if (md.m === "ctrl") {
      const w = this.data.wires.find((x) => x.id === md.id);
      if (!w) return;
      w.ctrl = [gp.x, gp.z];
      this.buildWire(w);
      this.dirty = true;
    }
  };

  private up = (e: PointerEvent) => {
    if (e.pointerType === "touch") {
      this.touches.delete(e.pointerId);
      if (this.pinchDistance) {
        if (!this.touches.size) this.pinchDistance = 0;
        return;
      }
    }
    const md = this.mode;
    this.mode = { m: "idle" };
    if (
      (md.m === "pan" || md.m === "orbit") &&
      !md.moved &&
      e.target === this.renderer.domElement
    ) {
      this.setNdc(e);
      const body =
        md.m === "orbit"
          ? this.ray.intersectObjects(
              [...this.parts.values()].map((p) => p.body),
              false,
            )[0]
          : undefined;
      this.cb.onSelect(
        body ? { kind: "part", id: body.object.userData["partId"] as string } : null,
      );
    }
    if (md.m === "drag" && md.moved) {
      const g = this.parts.get(md.id)!.group.position;
      this.cb.onMovePart(md.id, g.x, g.z);
    }
    if (md.m === "ctrl") {
      const w = this.data.wires.find((x) => x.id === md.id);
      if (w?.ctrl) this.cb.onWireCtrl(md.id, [...w.ctrl] as [number, number]);
    }
    if (md.m === "wire") {
      this.cb.onWireStart?.(null);
      if (this.preview) {
        this.disposeObj(this.preview);
        this.preview = null;
        this.dirty = true;
      }
      this.setNdc(e);
      const pin = this.hitPin();
      if (!md.moved) {
        this.cb.onPinInfo({ ref: md.from, x: e.clientX, y: e.clientY });
      } else if (pin) {
        const to = pin.userData as PinRef;
        if (to.partId !== md.from.partId || to.pin !== md.from.pin)
          this.cb.onConnect(md.from, {
            partId: to.partId,
            pin: to.pin,
            ...(to.pinId ? { pinId: to.pinId } : {}),
          });
      }
    }
  };

  private cancelGesture() {
    const md = this.mode;
    this.mode = { m: "idle" };
    if (md.m === "ctrl") {
      const wire = this.data.wires.find((item) => item.id === md.id);
      if (wire) {
        wire.ctrl = md.original;
        this.buildWire(wire);
      }
    }
    if (md.m === "drag") {
      this.syncParts();
      this.syncWires(md.id);
    }
    if (this.preview) {
      this.disposeObj(this.preview);
      this.preview = null;
    }
    this.dirty = true;
  }

  private cancel = (e: PointerEvent) => {
    this.touches.delete(e.pointerId);
    this.cancelGesture();
    if (!this.touches.size) this.pinchDistance = 0;
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  };
  private dragOver = (e: DragEvent) => {
    if (e.dataTransfer?.types.includes("application/x-part")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };
  private drop = (e: DragEvent) => {
    const type = e.dataTransfer?.getData("application/x-part");
    if (!type) return;
    e.preventDefault();
    const gp = this.groundPoint(e);
    if (gp) this.cb.onDropPart(type, this.snapV(gp.x), this.snapV(gp.z));
  };

  /** Drop a part at the visible center (used by click-to-add). */
  centerPoint(): [number, number] {
    return [this.snapV(this.target.x), this.snapV(this.target.z)];
  }
}
