/** Approximate local visual fixtures, not generated components or electrical evidence. */
import { ARDUINO_NANO } from "../../src/test/fixtures/generatedComponents";
import type { BuildOperation, Template } from "../../../../shared/lab/buildPlan";
import type {
  BodyPart,
  Engineering,
  Feature,
  MaterialSpec,
} from "../../../../shared/lab/generatedComponent";
const ev = { status: "APPROXIMATE", sourceIndex: null } as const;
const mat = (kind: MaterialSpec["kind"], color: string) => ({
  kind,
  color,
  metalness: 0,
  roughness: 0.55,
});
const v = (x: number, y: number, z: number) => ({ x, y, z });
const sz = (width: number, height: number, depth: number) => ({ width, height, depth });
function fixture(id: string, w: number, d: number, polygon = false) {
  const def = structuredClone(ARDUINO_NANO);
  def.id = id;
  def.name = "Local fixture";
  def.w = w / 20;
  def.d = d / 20;
  def.h = 0.4;
  def.pins = [];
  const board: BodyPart = {
    id: "board",
    role: "main-body",
    shape: polygon ? "extrusion" : "rounded-box",
    axis: "y",
    sizeMm: sz(w, 1.6, d),
    cornerRadiusMm: 2,
    outlineMm: polygon
      ? [
          { x: -w / 2, z: -d / 2 },
          { x: w / 2 - 4, z: -d / 2 },
          { x: w / 2, z: -d / 2 + 4 },
          { x: w / 2, z: d / 2 },
          { x: -w / 2, z: d / 2 },
        ]
      : [],
    positionMm: v(0, 0.8, 0),
    rotationDeg: v(0, 0, 0),
    material: mat("pcb", "#171b1a"),
    cutouts: [],
    evidence: ev,
  };
  const inset = polygon ? 4.5 : 2.5;
  for (const x of [-w / 2 + inset, w / 2 - inset])
    for (const z of [-d / 2 + inset, d / 2 - inset])
      board.cutouts.push({
        kind: "hole",
        shape: "cylinder",
        positionMm: v(x, 0, z),
        sizeMm: sz(2, 2, 2),
      });
  for (let i = 0; i < 7; i++)
    board.cutouts.push({
      kind: "hole",
      shape: "cylinder",
      positionMm: v((i - 3) * 2.15, 0, d / 2 - 2.4),
      sizeMm: sz(0.9, 2, 0.9),
    });
  const features: Feature[] = [],
    plan: BuildOperation[] = [{ builder: "pcb", partId: "board" }];
  function add(
    name: string,
    template: Template,
    size: [number, number, number],
    x: number,
    z: number,
    opts: BuildOperation["parameters"] = {},
    rotation: [number, number, number] = [0, 0, 0],
    color = "#222527",
  ) {
    features.push({
      id: name,
      kind: "other",
      shape: "box",
      sizeMm: sz(...size),
      positionMm: v(0, 0, 0),
      rotationDeg: v(0, 0, 0),
      material: mat("plastic", color),
      label: null,
      array: null,
      evidence: ev,
    });
    plan.push({
      builder: "box",
      partId: name,
      parent: 0,
      anchor: "top",
      position: [x, 0, z],
      rotation,
      template,
      parameters: opts,
    });
  }
  const engineering = structuredClone(def.engineering) as Engineering;
  engineering.bodies = [board];
  engineering.features = features;
  engineering.terminals = [];
  engineering.buildPlan = plan;
  engineering.markings = [
    {
      text: "SENSOR",
      surface: "top",
      positionMm: v(0, 1.61, -d / 2 + 2),
      heightMm: 1.1,
      color: "#f0f0e8",
      evidence: ev,
    },
  ];
  def.engineering = engineering;
  return { def, add, engineering };
}
export function localSensorFixture() {
  const f = fixture("generated-local-sensor", 24, 20);
  f.add("port-left", "jst", [5, 2.5, 4], -9, 0, { pinCount: 4 }, [0, 90, 0], "#e6e2d5");
  f.add("port-right", "jst", [5, 2.5, 4], 9, 0, { pinCount: 4 }, [0, -90, 0], "#e6e2d5");
  f.add("sensor", "sensor-can", [2.6, 1.1, 2.6], 0, 0, { openingMm: 0.45 }, [0, 0, 0], "#c3c5c4");
  f.add("ic", "sot", [2.6, 0.9, 2.9], -4, -2, { pinCount: 6, pitchMm: 0.95 });
  f.add("ic2", "sot", [2.5, 0.9, 2.8], 4, -2, { pinCount: 6, pitchMm: 0.95 });
  for (let i = 0; i < 6; i++)
    f.add(
      `r${i}`,
      i % 2 ? "smd-capacitor" : "smd-resistor",
      [1.6, 0.55, 0.8],
      -5 + i * 2,
      3,
      {},
      [0, 0, 0],
      i % 2 ? "#af936c" : "#272727",
    );
  return f.def;
}
export function localControllerFixture() {
  const f = fixture("generated-local-controller", 38, 24, true);
  f.add("processor", "soic", [6, 1.5, 9], -2, 0, { pinCount: 12, pitchMm: 1.27 });
  f.add("usb", "usb", [8, 3, 6], 12, -4, { pinCount: 4 }, [0, 90, 0], "#bcbfc0");
  f.add("button", "button", [5, 2.5, 5], -12, -5, {}, [0, 0, 0], "#777b7d");
  for (let i = 0; i < 5; i++)
    f.add(`c${i}`, "smd-capacitor", [1.6, 0.6, 0.8], -8 + i * 2.4, 5, {}, [0, 0, 0], "#b9a078");
  return f.def;
}
