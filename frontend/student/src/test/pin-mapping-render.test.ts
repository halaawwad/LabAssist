/**
 * Sprint 6: evidence-mapped generated components in the web lab. Candidates are
 * compiled by the backend compiler, mapped from structured (mocked) readings, then
 * rendered; wire anchors must be exactly the verified contact positions.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normalizeCompactComponent } from "../../../../backend/api/src/generated-catalog/compact-component";
import {
  applyPinMappingEvidence,
  mergeMappingReadings,
  parseMappingReading,
  type MappingInputs,
  type PinMappingEvidence,
  type SpatialObservation,
} from "../../../../backend/api/src/generated-catalog/pin-mapping-evidence";
import { MM_PER_SCENE_UNIT } from "../../../../backend/api/src/generated-catalog/aipm-parts";
import { CATALOG_MAP, pinLocal, type PartDef } from "@/lib/lab/catalog";
import { buildModel } from "@/lib/lab/models";
import { connectorFor } from "@/lib/lab/wireCompatibility";
import {
  normalizeGeneratedDefinition,
  type Engineering,
} from "../../../../shared/lab/generatedComponent";
import { ARDUINO_NANO } from "./fixtures/generatedComponents";

const fixtures = resolve(process.cwd(), "../../backend/api/test/fixtures");
const read = (name: string) =>
  JSON.parse(readFileSync(resolve(fixtures, name), "utf8").replace(/^\uFEFF/, ""));
const ID = "Acme Module 10";
const sources: Parameters<typeof applyPinMappingEvidence>[1] = [
  {
    index: 0,
    url: "https://acme.test/m10.pdf",
    title: "Datasheet",
    kind: "pdf",
    tier: "manufacturer",
  },
  {
    index: 1,
    url: "https://acme.test/top.jpg",
    title: "photo",
    kind: "image",
    tier: "manufacturer",
  },
  {
    index: 2,
    url: "https://acme.test/angle.jpg",
    title: "photo",
    kind: "image",
    tier: "manufacturer",
  },
];
const inputs = {
  identity: ID,
  documentaryText: { 0: "VCC supply GND ground SDA data SCL clock VIN OUT" },
  imageHashes: { 1: "a".repeat(64), 2: "b".repeat(64) },
};
const board = (cutouts: unknown[] = []) => ({
  type: "pcb",
  size: [20, 1.6, 12],
  position: [0, 0.8, 0],
  color: "green",
  cutouts,
});
const pins = (names: string[], kinds: string[]) =>
  names.map((name, i) => ({ name, kind: kinds[i], function: `${name} documented`, source: 0 }));
const readings = (part: number, labels: string[], extra: object = {}) =>
  mergeMappingReadings(
    ID,
    [1, 2].map((source, k) =>
      parseMappingReading(
        {
          product: ID,
          revision: "B",
          observations: [
            {
              method: "image",
              sourceIndex: source,
              imageSha256: (inputs.imageHashes as Record<number, string>)[source],
              product: ID,
              revision: "B",
              region: [0.2, 0.6, 0.5, 0.2],
              view: "top",
              imageUp: "-z",
              order: "left-to-right",
              part,
              labels,
              ...extra,
            },
          ],
        },
        ["a", "b"][k]!,
      )!,
    ),
  )!;

const FAMILIES = {
  header: {
    raw: {
      revision: "B",
      size: [20, 10.1, 12],
      parts: [
        board(
          [-3.81, -1.27, 1.27, 3.81].map((x) => ({
            kind: "hole",
            shape: "cylinder",
            diameter: 1,
            position: [x, 0, 4],
          })),
        ),
        {
          type: "maleHeader",
          size: [10.16, 8.5, 2.54],
          position: [0, 5.85, 4],
          rows: 1,
          columns: 4,
          pitch: 2.54,
        },
      ],
      buildPlan: [
        { builder: "pcb", part: 0 },
        { builder: "maleHeader", part: 1, parent: 0, anchor: "top" },
      ],
      pins: pins(["VCC", "GND", "SDA", "SCL"], ["power", "ground", "sda", "scl"]),
    },
    evidence: readings(1, ["VCC", "GND", "SDA", "SCL"]),
    connector: "header",
  },
  pads: {
    raw: {
      revision: "B",
      size: [20, 1.6, 12],
      parts: [
        board(
          [-2.54, 0, 2.54].map((x) => ({
            kind: "hole",
            shape: "cylinder",
            diameter: 1,
            position: [x, 0, -4],
          })),
        ),
      ],
      buildPlan: [{ builder: "pcb", part: 0 }],
      pins: pins(["VIN", "GND", "OUT"], ["power", "ground", "analog"]),
    },
    evidence: readings(0, ["VIN", "GND", "OUT"], { holes: [0, 1, 2] }),
    connector: "solder",
  },
  jst: {
    raw: {
      revision: "B",
      size: [20, 7.6, 12],
      parts: [board(), { type: "box", size: [12, 6, 6], position: [0, 4.6, 0] }],
      buildPlan: [
        { builder: "pcb", part: 0 },
        {
          builder: "box",
          part: 1,
          parent: 0,
          anchor: "top",
          template: "jst",
          parameters: { pinCount: 4, pitchMm: 2 },
        },
      ],
      pins: pins(["GND", "VCC", "SDA", "SCL"], ["ground", "power", "sda", "scl"]),
    },
    evidence: readings(1, ["GND", "VCC", "SDA", "SCL"]),
    connector: "unknown",
  },
};

function definitionFor(
  id: string,
  raw: unknown,
  evidence: PinMappingEvidence | undefined,
  src = sources,
  ctx: MappingInputs = inputs,
  name = ID,
): PartDef {
  const mapped = applyPinMappingEvidence(raw, src, evidence, ctx);
  const normalized = normalizeCompactComponent(mapped.raw, name, src).value!;
  const def: PartDef = structuredClone(ARDUINO_NANO);
  delete def.geometry;
  def.id = id;
  def.engineering = normalized.engineering;
  def.spec = normalized.partSpec;
  def.pins = normalized.engineering.terminals
    .filter((t) => t.wireable)
    .map((t) => ({ name: t.name, kind: t.kind, dir: t.direction ?? "io" })) as PartDef["pins"];
  return normalizeGeneratedDefinition(def) as PartDef;
}

describe("evidence-mapped generated components in the web lab", () => {
  const ids: string[] = [];
  afterAll(() => ids.forEach((id) => delete CATALOG_MAP[id]));

  it.each(Object.entries(FAMILIES))(
    "renders the %s family with wire anchors on the verified contacts",
    (family, { raw, evidence, connector }) => {
      const def = definitionFor(`generated-mapped-${family}`, raw, evidence);
      CATALOG_MAP[def.id] = def;
      ids.push(def.id);
      const engineering = def.engineering as Engineering;
      const model = buildModel(def);
      expect(model.userData["geometry"]).toBe("engineered");
      expect(def.pins.length).toBeGreaterThan(0);
      def.pins.forEach((pin, index) => {
        const terminal = engineering.terminals.find((t) => t.name === pin.name)!;
        const anchor = pinLocal(def, index);
        expect(anchor[0]).toBeCloseTo(terminal.positionMm.x / MM_PER_SCENE_UNIT, 6);
        expect(anchor[1]).toBeCloseTo(terminal.positionMm.y / MM_PER_SCENE_UNIT, 6);
        expect(anchor[2]).toBeCloseTo(terminal.positionMm.z / MM_PER_SCENE_UNIT, 6);
      });
      // Contacts are ordered along +X exactly as the evidence reads them.
      const xs = (evidence.observations[0] as SpatialObservation).labels.map(
        (label: string) =>
          pinLocal(
            def,
            def.pins.findIndex((pin) => pin.name === label),
          )[0],
      );
      expect([...xs].sort((a: number, b: number) => a - b)).toEqual(xs);
      // A JST contact mates with a plug, so its wire fit stays unconfirmed (shared rule).
      expect(connectorFor(def.id, 0)).toBe(connector);
    },
  );

  it("renders the saved BME280 extraction with its evidence-mapped header", () => {
    const saved = read("bme280-saved-mapping-evidence.json");
    const raw = { ...read("live-bme280-extraction.json"), revision: "STEMMA QT" };
    const ctx = {
      identity: saved.name,
      documentaryText: saved.documentaryText,
      imageHashes: saved.imageHashes,
    };
    const evidence = mergeMappingReadings(
      saved.name,
      saved.mockedReadings.map((r: unknown, i: number) => parseMappingReading(r, ["a", "b"][i]!)!),
    )!;
    const def = definitionFor(
      "generated-mapped-bme280",
      raw,
      evidence,
      saved.sources,
      ctx,
      saved.name,
    );
    CATALOG_MAP[def.id] = def;
    ids.push(def.id);
    const model = buildModel(def);
    expect(model.userData["geometry"]).toBe("engineered");
    // Only the documented supply/ground pins are wireable in the saved extraction; the
    // signal pins with undocumented kinds are appended as unverified pins.
    expect(def.pins.filter((pin) => !pin.unverified).map((pin) => pin.name)).toEqual([
      "VIN",
      "GND",
      "3Vo",
    ]);
    expect(def.pins.filter((pin) => pin.unverified).map((pin) => pin.name)).toEqual([
      "SCK",
      "SDO",
      "SDI",
      "CS",
    ]);
    const x = (name: string) =>
      pinLocal(
        def,
        def.pins.findIndex((pin) => pin.name === name),
      )[0];
    expect(x("VIN")).toBeLessThan(x("3Vo"));
    expect(x("3Vo")).toBeLessThan(x("GND"));
    expect(x("VIN") * MM_PER_SCENE_UNIT).toBeCloseTo(-7.62, 4);
    expect(connectorFor(def.id, 0)).toBe("header");
  });
});
