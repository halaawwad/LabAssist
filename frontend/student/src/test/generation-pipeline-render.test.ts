import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Vector3 } from "three";
import { normalizeCompactComponent } from "../../../../backend/api/src/generated-catalog/compact-component";
import type { PartDef } from "@/lib/lab/catalog";
import { buildModel } from "@/lib/lab/models";
import { ARDUINO_NANO } from "./fixtures/generatedComponents";

it("renders the geometry normalized from the saved production Gemini response", () => {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../backend/api/test/fixtures/compact-1n4007.json"),
      "utf8",
    ),
  );
  const normalized = normalizeCompactComponent(raw, "1N4007", []).value!;
  const definition = structuredClone(ARDUINO_NANO);
  definition.id = "generated-saved-response";
  definition.engineering = normalized.engineering;
  definition.spec = normalized.partSpec as NonNullable<PartDef["spec"]>;
  definition.pins = [];
  const model = buildModel(definition);
  expect(model.userData["geometry"]).toBe("engineered");
  expect(model.getObjectByName("body:body-0")).toBeDefined();
  expect(model.getObjectByName("feature:other:feature-0")).toBeDefined();
  expect(model.getObjectByName("feature:other:feature-2")).toBeDefined();
});

it("passes rich saved geometry to Noor and preserves holes, paths, repeats and terminal geometry", () => {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../backend/api/test/fixtures/compact-rich-geometry.json"),
      "utf8",
    ).replace(/^\uFEFF/, ""),
  );
  const normalized = normalizeCompactComponent(raw, "Example module", [
    {
      index: 0,
      url: "https://example.test/spec.pdf",
      title: "Spec",
      kind: "pdf",
      tier: "manufacturer",
    },
  ]).value!;
  const definition = structuredClone(ARDUINO_NANO);
  definition.id = "generated-rich-response";
  definition.engineering = normalized.engineering;
  definition.spec = normalized.partSpec as NonNullable<PartDef["spec"]>;
  definition.pins = [];
  const model = buildModel(definition);
  expect(model.userData["geometry"]).toBe("engineered");
  expect(model.getObjectByName("body:body-0")?.userData["builder"]).toBe("noor-pcb");
  expect(model.getObjectByName("feature:ic:feature-0")?.userData["builder"]).toBe("noor-chip");
  expect(model.getObjectByName("feature:cable:feature-1")?.userData["builder"]).toBe("noor-lead");
  expect(model.getObjectByName("feature:resistor:feature-2")?.userData["builder"]).toBe(
    "noor-repeat",
  );
  expect(model.getObjectByName("feature:socket:feature-3")?.userData["builder"]).toBe(
    "noor-headers",
  );
  expect(model.getObjectByName("feature:other:pin-geometry-0")?.userData["builder"]).toBe(
    "noor-primitive",
  );
});

it("executes an explicit plan for a saved response, including attachments and repeated parts", () => {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../backend/api/test/fixtures/compact-rich-geometry.json"),
      "utf8",
    ).replace(/^\uFEFF/, ""),
  );
  delete raw.parts[3].count;
  delete raw.parts[3].step;
  raw.buildPlan = [
    { builder: "pcb", part: 0 },
    { builder: "chip", part: 1, parent: 0 },
    { builder: "lead", part: 2 },
    { builder: "smd", part: 3, count: 3, step: [3, 0, 0] },
    { builder: "femaleHeader", part: 4 },
  ];
  const normalized = normalizeCompactComponent(raw, "Example module", []).value!;
  expect(normalized.engineering.buildPlan).toHaveLength(5);
  const def = structuredClone(ARDUINO_NANO);
  def.id = "generated-plan";
  def.engineering = normalized.engineering;
  def.spec = normalized.partSpec as NonNullable<PartDef["spec"]>;
  def.pins = [];
  const model = buildModel(def);
  expect(model.getObjectByName("body:body-0")?.userData["plannedBuilder"]).toBe("pcb");
  expect(model.getObjectByName("feature:ic:feature-0")?.parent?.name).toBe("body:body-0");
  const plan = model.getObjectByName("build-plan")!;
  expect(plan.children.filter((item) => item.userData["plannedBuilder"] === "smd")).toHaveLength(3);
  expect(model.getObjectByName("feature:cable:feature-1")?.userData["plannedBuilder"]).toBe("lead");
  expect(model.getObjectByName("feature:other:pin-geometry-0")).toBeDefined();
});

it("rejects unknown builders and invalid references", () => {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../backend/api/test/fixtures/compact-rich-geometry.json"),
      "utf8",
    ).replace(/^\uFEFF/, ""),
  );
  raw.buildPlan = [{ builder: "eval", part: 0 }];
  expect(normalizeCompactComponent(raw, "Example", []).value).toBeNull();
  raw.buildPlan = [{ builder: "pcb", part: 0, parent: 0 }];
  expect(normalizeCompactComponent(raw, "Example", []).value).toBeNull();
});

it("moves a documented terminal with its planned parent and rotation while keeping its identity", () => {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../backend/api/test/fixtures/compact-rich-geometry.json"),
      "utf8",
    ).replace(/^\uFEFF/, ""),
  );
  raw.pins = [
    {
      number: 1,
      name: "SIG",
      function: "Signal",
      kind: "digital",
      source: 0,
      position: [15, 2, 0],
      terminalType: "wire-lead",
      exit: "+x",
    },
  ];
  raw.buildPlan = [
    { builder: "pcb", part: 0, position: [2, 0, 1], rotation: [0, 90, 0] },
    { builder: "chip", part: 1 },
    { builder: "lead", part: 2, parent: 0, position: [10, 4, 0], rotation: [0, 90, 0] },
    { builder: "smd", part: 3 },
    { builder: "femaleHeader", part: 4 },
  ];
  const value = normalizeCompactComponent(raw, "Module", [
    {
      index: 0,
      url: "https://example.test/spec.pdf",
      title: "Spec",
      kind: "pdf",
      tier: "manufacturer",
    },
  ]).value!;
  expect(value.engineering.terminals[0]).toMatchObject({
    id: "pin-1",
    name: "SIG",
    builderPositionMm: { x: 15, y: 2, z: 0 },
    exit: "-x",
    wireable: true,
  });
  const terminal = value.engineering.terminals[0]!;
  expect(terminal.positionMm.x).toBeCloseTo(2);
  expect(terminal.positionMm.y).toBeCloseTo(4);
  expect(terminal.positionMm.z).toBeCloseTo(-9);
  const def = structuredClone(ARDUINO_NANO);
  def.id = "generated-plan-transform";
  def.engineering = value.engineering;
  def.spec = value.partSpec as NonNullable<PartDef["spec"]>;
  def.pins = [];
  const model = buildModel(def),
    lead = model.getObjectByName("feature:cable:feature-1")!;
  lead.updateWorldMatrix(true, true);
  const actual = lead.getWorldPosition(new Vector3()).multiplyScalar(20);
  expect(actual.x).toBeCloseTo(2);
  expect(actual.y).toBeCloseTo(4);
  expect(actual.z).toBeCloseTo(-9);
});

it("uses the same anchored parent transform for geometry and documented terminals", () => {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../backend/api/test/fixtures/compact-rich-geometry.json"),
      "utf8",
    ).replace(/^\uFEFF/, ""),
  );
  raw.pins = [
    {
      number: 1,
      name: "SIG",
      function: "Signal",
      kind: "digital",
      source: 0,
      position: [15, 2, 0],
      terminalType: "wire-lead",
      exit: "+x",
    },
  ];
  raw.buildPlan = [
    { builder: "pcb", part: 0, position: [2, 0, 1], rotation: [0, 90, 0] },
    { builder: "chip", part: 1 },
    {
      builder: "lead",
      part: 2,
      parent: 0,
      anchor: "top",
      position: [5, 0, 0],
      rotation: [0, 90, 0],
    },
    { builder: "smd", part: 3 },
    { builder: "femaleHeader", part: 4 },
  ];
  const value = normalizeCompactComponent(raw, "Module", [
    {
      index: 0,
      url: "https://example.test/spec.pdf",
      title: "Spec",
      kind: "pdf",
      tier: "manufacturer",
    },
  ]).value!;
  expect(value).toBeTruthy();
  const def = structuredClone(ARDUINO_NANO);
  def.id = "generated-anchor-terminal";
  def.engineering = value.engineering;
  def.spec = value.partSpec as NonNullable<PartDef["spec"]>;
  def.pins = [];
  const model = buildModel(def),
    lead = model.getObjectByName("feature:cable:feature-1")!;
  lead.updateWorldMatrix(true, true);
  const actual = lead.getWorldPosition(new Vector3()).multiplyScalar(20),
    terminal = value.engineering.terminals[0]!;
  expect(actual.x).toBeCloseTo(terminal.positionMm.x);
  expect(actual.y).toBeCloseTo(terminal.positionMm.y);
  expect(actual.z).toBeCloseTo(terminal.positionMm.z);
});

it("retains builder-specific shapes, contact arrays and path parameters", () => {
  const builders = [
    "box",
    "cylinder",
    "chip",
    "maleHeader",
    "femaleHeader",
    "terminal",
    "smd",
    "lead",
    "ring",
    "cone",
  ];
  const parts: Record<string, unknown>[] = [
    { type: "pcb", size: [40, 1, 30], position: [0, 0.5, 0], color: "#007744" },
    ...builders.map((builder, i) => ({
      type: "detail",
      size: builder === "smd" ? [3, 0.5, 2] : [4, 2, 4],
      position: [i * 3 - 15, 3, 0],
      color: "#778899",
      ...(builder === "lead"
        ? {
            path: [
              [0, 0, 0],
              [2, 2, 0],
              [4, 0, 0],
            ],
          }
        : {}),
      ...(["maleHeader", "femaleHeader", "terminal"].includes(builder)
        ? { rows: 1, columns: 2, pitch: 2 }
        : {}),
      ...(builder === "ring" ? { innerDiameter: 2 } : {}),
      ...(builder === "cone" ? { topDiameter: 1 } : {}),
    })),
  ];
  const raw = {
    size: [40, 8, 30],
    parts,
    buildPlan: [
      { builder: "pcb", part: 0 },
      ...builders.map((builder, i) => ({ builder, part: i + 1 })),
    ],
  };
  const value = normalizeCompactComponent(raw, "Fixture", []).value!;
  expect(value.engineering.features[3]!.array).toEqual({ rows: 1, columns: 2, pitchMm: 2 });
  expect(value.engineering.features[8]!.innerDiameterMm).toBe(2);
  expect(value.engineering.features[9]!.topDiameterMm).toBe(1);
  const def = structuredClone(ARDUINO_NANO);
  def.id = "generated-all-builders";
  def.engineering = value.engineering;
  def.spec = value.partSpec as NonNullable<PartDef["spec"]>;
  def.pins = [];
  const model = buildModel(def),
    plan = model.getObjectByName("build-plan");
  expect(model.userData["modelUnavailable"]).not.toBe(true);
  expect(
    plan?.children
      .filter((child) => child.userData["plannedBuilder"])
      .map((child) => child.userData["plannedBuilder"]),
  ).toEqual(["pcb", ...builders]);
});

it("builds a polygon PCB with a real through hole and retains mounted features", () => {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../backend/api/test/fixtures/compact-rich-geometry.json"),
      "utf8",
    ).replace(/^\uFEFF/, ""),
  );
  raw.parts[0].outline = [
    [-22.5, -15],
    [22.5, -15],
    [22.5, 15],
    [0, 10],
    [-22.5, 15],
  ];
  raw.buildPlan = [
    { builder: "pcb", part: 0 },
    { builder: "chip", part: 1, parent: 0 },
    { builder: "lead", part: 2 },
    { builder: "smd", part: 3, count: 3, step: [3, 0, 0] },
    { builder: "femaleHeader", part: 4 },
  ];
  const value = normalizeCompactComponent(raw, "Polygon module", []).value!;
  expect(value.engineering.bodies[0]).toMatchObject({
    shape: "extrusion",
    outlineMm: [
      { x: -22.5, z: -15 },
      { x: 22.5, z: -15 },
      { x: 22.5, z: 15 },
      { x: 0, z: 10 },
      { x: -22.5, z: 15 },
    ],
  });
  const def = structuredClone(ARDUINO_NANO);
  def.id = "generated-polygon";
  def.engineering = value.engineering;
  def.spec = value.partSpec as NonNullable<PartDef["spec"]>;
  def.pins = [];
  const model = buildModel(def),
    board = model.getObjectByName("body:body-0")!;
  expect(model.userData["modelUnavailable"]).not.toBe(true);
  expect(board.userData["plannedBuilder"]).toBe("pcb");
  expect(board.getObjectByName("feature:ic:feature-0")).toBeDefined();
  expect(board.children.some((child) => child.type === "Mesh")).toBe(true);
});

it("rejects polygon coordinates inconsistent with declared board depth", () => {
  const raw = {
    size: [23, 98, 1.6],
    parts: [
      {
        type: "pcb",
        size: [23, 98, 1.6],
        position: [0, 0, 0],
        outline: [
          [-11.5, 37],
          [11.5, 37],
          [0, -49],
        ],
      },
      { type: "detail", size: [1, 1, 1] },
    ],
    buildPlan: [
      { builder: "pcb", part: 0 },
      { builder: "box", part: 1 },
    ],
  };
  const result = normalizeCompactComponent(raw, "Example", []);
  expect(result.value).toBeNull();
  expect(result.rejected).toContain(
    "PCB outline exceeds its declared local X/Z size; coordinates or dimensions are inconsistent",
  );
});

it("rejects self-intersecting PCB outlines and accepts an explicitly closed outline", () => {
  const raw: {
    size: number[];
    parts: [{ outline: number[][] } & Record<string, unknown>, Record<string, unknown>];
    buildPlan: Record<string, unknown>[];
  } = {
    size: [20, 2, 20],
    parts: [
      {
        type: "pcb",
        size: [20, 1, 20],
        position: [0, 0.5, 0],
        outline: [
          [-8, -8],
          [8, 8],
          [-8, 8],
          [8, -8],
        ],
      },
      { type: "detail", size: [1, 1, 1] },
    ],
    buildPlan: [
      { builder: "pcb", part: 0 },
      { builder: "box", part: 1 },
    ],
  };
  expect(normalizeCompactComponent(raw, "Example", []).rejected).toContain(
    "PCB outline self-intersects",
  );
  raw.parts[0].outline = [
    [-8, -8],
    [8, -8],
    [8, 8],
    [-8, 8],
    [-8, -8],
  ];
  expect(
    normalizeCompactComponent(raw, "Example", []).value?.engineering.bodies[0]?.outlineMm,
  ).toHaveLength(4);
});
