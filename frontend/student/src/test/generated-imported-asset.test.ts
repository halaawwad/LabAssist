/**
 * Sprint 6 Part 2: a ready-made package model (the real, curated KiCad PDIP-8 GLB served
 * by the backend) drawn in the lab, with pins on its own mesh leads.
 *
 * The LM393P electrical data below are TEST EXPECTATIONS from the TI datasheet (page 5),
 * used only to build a fixture; production code never contains them.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { CATALOG_MAP, pinLocal, type PartDef } from "@/lib/lab/catalog";
import { buildModel } from "@/lib/lab/models";
import { checkWireFit, connectorFor } from "@/lib/lab/wireCompatibility";
import { WIRE_TYPES, type CircuitData } from "@/lib/lab/types";
import {
  normalizeGeneratedDefinition,
  generatedStatusText,
} from "../../../../shared/lab/generatedComponent";
import {
  assetOf,
  componentAsset,
  registerComponentAsset,
} from "../../../../shared/lab/componentAsset";
import {
  LM393P_EXPECTED_PINS as LM393,
  hybridDefinition as build,
} from "./fixtures/hybridComponents";

const assets = path.resolve(__dirname, "../../../../backend/api/assets/component-models");
const manifest = JSON.parse(readFileSync(path.join(assets, "manifest.json"), "utf8"));
const entry = manifest.assets.find((asset: { package: string }) => asset.package === "PDIP-8");
const bytes = readFileSync(path.join(assets, `${entry.sha256}.glb`));
const DOCUMENTED = build(entry, "generated-lm393p-hybrid-fixture", true);
const UNDOCUMENTED = build(entry, "generated-lm393p-geometry-only-fixture", false);

describe("ready-made package model in the Hardware Lab", () => {
  beforeAll(async () => {
    expect(await registerComponentAsset(entry.sha256, new Uint8Array(bytes))).toBe(true);
    for (const def of [DOCUMENTED, UNDOCUMENTED])
      CATALOG_MAP[def.id] = normalizeGeneratedDefinition(def);
  });
  afterAll(() => {
    for (const def of [DOCUMENTED, UNDOCUMENTED]) delete CATALOG_MAP[def.id];
  });

  it("verifies the checksum and refuses tampered or mislabelled bytes", async () => {
    const tampered = new Uint8Array(bytes);
    tampered[200] = tampered[200]! ^ 0xff;
    expect(await registerComponentAsset("a".repeat(64), new Uint8Array(bytes))).toBe(false);
    expect(await registerComponentAsset("b".repeat(64), tampered)).toBe(false);
    expect(componentAsset(entry.sha256)!.triangles).toBe(entry.measurements.triangles);
  });

  it("accepts only LabAssist asset addresses with a matching checksum", () => {
    const engineering = (
      DOCUMENTED as unknown as { engineering: { asset: Record<string, unknown> } }
    ).engineering;
    expect(assetOf(engineering)).not.toBeNull();
    expect(
      assetOf({
        ...engineering,
        asset: { ...engineering.asset, uri: "https://evil.test/model.glb" },
      }),
    ).toBeNull();
    expect(
      assetOf({
        ...engineering,
        asset: { ...engineering.asset, uri: `/v1/catalog/assets/${"c".repeat(64)}.glb` },
      }),
    ).toBeNull();
    expect(
      assetOf({
        ...engineering,
        asset: { ...engineering.asset, mapping: { status: "AMBIGUOUS" } },
      }),
    ).toBeNull();
  });

  it("draws the imported mesh with one mesh per lead, at the lab scale", () => {
    const group = buildModel(CATALOG_MAP[DOCUMENTED.id]!);
    const imported = group.getObjectByName("imported-component")!;
    expect(imported).toBeDefined();
    expect(group.userData["geometry"]).toBe("imported");
    const leads = imported.children.filter((child) => child.userData["terminalNumber"]);
    expect(leads.map((lead) => lead.userData["terminalNumber"]).sort()).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    const box = new THREE.Box3().setFromObject(imported);
    // 1 scene unit = 20 mm; the converted model is 9.27 x 6.98 x 7.87 mm.
    expect((box.max.x - box.min.x) * 20).toBeCloseTo(entry.measurements.overall.widthMm, 1);
    expect((box.max.y - box.min.y) * 20).toBeCloseTo(entry.measurements.overall.heightMm, 1);
    // Printed markings need a canvas; they are checked in the real browser run.
  });

  it("puts every pin target on the lead mesh with the same physical number", () => {
    const def = CATALOG_MAP[DOCUMENTED.id]!;
    const imported = buildModel(def).getObjectByName("imported-component")!;
    def.pins.forEach((pin, index) => {
      const lead = imported.children.find(
        (child) => child.userData["terminalNumber"] === pin.physicalNumber,
      ) as THREE.Mesh;
      const box = new THREE.Box3().setFromObject(lead).expandByScalar(0.002);
      expect(box.containsPoint(new THREE.Vector3(...pinLocal(def, index)))).toBe(true);
    });
    // Positions come from the mesh, not from the standard DIP layout.
    expect(def.pins[0]!.position![1]).toBeCloseTo(entry.terminals[0].positionMm.y / 20, 5);
    expect(def.pins.map((pin) => pin.name)).toEqual(LM393);
    expect(def.pins.every((pin) => pin.positionSource === "derived" && !pin.unverified)).toBe(true);
  });

  it("keeps undocumented leads connectable but electrically unconfirmed", () => {
    const def = CATALOG_MAP[UNDOCUMENTED.id]!;
    expect(def.pins).toHaveLength(8);
    expect(def.pins.every((pin) => pin.unverified)).toBe(true);
    const data: CircuitData = {
      parts: [
        { id: "u", type: "arduino-uno", x: 0, z: 0, rot: 0 },
        { id: "c", type: UNDOCUMENTED.id, x: 4, z: 0, rot: 0 },
      ],
      wires: [],
    } as unknown as CircuitData;
    expect(connectorFor(UNDOCUMENTED.id, 0)).toBe("solder");
    // Some cable physically fits; every such connection is reported as unconfirmed.
    const fits = WIRE_TYPES.map((wire) =>
      checkWireFit(
        data,
        { partId: "u", pin: 0 },
        { partId: "c", pin: 0, pinId: "pin-1" },
        wire.value,
      ),
    ).filter((fit) => fit.ok);
    expect(fits.length).toBeGreaterThan(0);
    expect(fits.every((fit) => (fit as { electrical?: string }).electrical === "unconfirmed")).toBe(
      true,
    );
  });

  it("falls back to the procedural model when the asset is not loaded", () => {
    const missing = JSON.parse(JSON.stringify(DOCUMENTED));
    missing.id = "generated-lm393p-unloaded-fixture";
    missing.engineering.asset.sha256 = "d".repeat(64);
    missing.engineering.asset.uri = `/v1/catalog/assets/${"d".repeat(64)}.glb`;
    const group = buildModel(normalizeGeneratedDefinition(missing));
    expect(group.userData["geometry"]).toBe("engineered");
  });

  it("labels the model as a generic package model", () => {
    expect(generatedStatusText(CATALOG_MAP[DOCUMENTED.id]!)).toMatch(
      /^Generic PDIP-8 package model;/,
    );
  });
});
