import { describe, expect, it } from "vitest";
import { Mesh, Vector3 } from "three";
import { anchorPosition, pointOnBoard } from "../lib/lab/planPlacement";
import { buildModel } from "../lib/lab/models";
import { localSensorFixture, localControllerFixture } from "../../tests/browser/template-fixtures";
import { buildParametricTemplate } from "../lib/lab/parametricTemplates";
import { TEMPLATES } from "../../../../shared/lab/buildPlan";
import type { Engineering } from "../../../../shared/lab/generatedComponent";
import {
  TEMPLATES as API_TEMPLATES,
  BUILDERS as API_BUILDERS,
  ANCHORS as API_ANCHORS,
} from "../../../../backend/api/src/generated-catalog/build-plan";
import { BUILDERS, ANCHORS } from "../../../../shared/lab/buildPlan";

describe("parametric assemblies", () => {
  it("keeps the API and web execution registries in sync", () => {
    expect(API_TEMPLATES).toEqual(TEMPLATES);
    expect(API_BUILDERS).toEqual(BUILDERS);
    expect(API_ANCHORS).toEqual(ANCHORS);
  });
  it("calculates centred and rotated surface attachment in mm", () => {
    const board = { width: 20, height: 1.6, depth: 12 },
      part = { width: 4, height: 2, depth: 6 };
    expect(anchorPosition("top", board, part, [0, 0, 0], [3, 0, 1])).toEqual([3, 1.8, 1]);
    expect(anchorPosition("top", board, part, [0, 0, 90])[1]).toBeCloseTo(2.8);
    expect(anchorPosition("rightEdge", board, part, [0, 0, 0])[0]).toBe(12);
  });
  it("respects an irregular PCB boundary", () => {
    const board = (localControllerFixture().engineering as Engineering).bodies[0]!;
    expect(pointOnBoard(board, 0, 0)).toBe(true);
    expect(pointOnBoard(board, 18.9, -11.9)).toBe(false);
  });
  it("executes fixture templates in the production model factory with attachment heights", () => {
    for (const fixture of [localSensorFixture(), localControllerFixture()]) {
      const model = buildModel(fixture);
      expect(model.userData["modelUnavailable"]).not.toBe(true);
      const board = model.getObjectByName("body:board")!;
      expect(board).toBeDefined();
      expect(board.children.some((child) => child.userData["template"])).toBe(true);
      const component = board.children.find((child) => child.userData["template"])!;
      expect(component.position.y).toBeGreaterThan(1.6 / 40);
    }
    const model = buildModel(localSensorFixture()),
      port = model.getObjectByName("feature:other:port-left")!;
    expect(port.children.filter((child) => child.name === "connector-contact")).toHaveLength(4);
    expect(model.getObjectByName("sensor-can-with-opening")).toBeDefined();
    expect(port.getWorldPosition(new Vector3()).y).toBeGreaterThan(0);
  });
  it("draws a declared cylindrical can round, with its top opening", () => {
    const part = structuredClone((localSensorFixture().engineering as Engineering).features[0]!);
    part.sizeMm = { width: 16, height: 13.9, depth: 16 };
    const group = buildParametricTemplate("round-can", part, { openingMm: 13.4 });
    const can = group.getObjectByName("round-can") as Mesh,
      face = group.getObjectByName("round-can-opening") as Mesh;
    expect(can.geometry.type).toBe("CylinderGeometry");
    expect(face.geometry.type).toBe("CylinderGeometry");
    expect(group.getObjectByName("sensor-can-with-opening")).toBeUndefined();
  });
  it("constructs each registered template and the requested package contacts", () => {
    const part = structuredClone((localSensorFixture().engineering as Engineering).features[0]!);
    part.sizeMm = { width: 10, height: 3, depth: 10 };
    for (const template of TEMPLATES) {
      const group = buildParametricTemplate(template, part, { pinCount: 8, pitchMm: 1 });
      expect(group.children.length, template).toBeGreaterThan(0);
      if (["dip", "soic", "sot"].includes(template))
        expect(group.children.filter((c) => c.name === "package-lead")).toHaveLength(8);
      if (["qfn", "lga"].includes(template))
        expect(group.children.filter((c) => c.name === "package-contact")).toHaveLength(8);
      if (template === "qfp") {
        expect(group.children.filter((c) => c.name === "package-lead")).toHaveLength(8);
        expect(group.children.filter((c) => c.name === "package-foot")).toHaveLength(8);
      }
    }
    expect(() => buildParametricTemplate("dip", part, {})).toThrow("explicit valid pin count");
    const usb = buildParametricTemplate("usb", part, { pinCount: 4 });
    expect(usb.getObjectByName("connector-roof")).toBeDefined();
    expect(usb.children.filter((c) => c.name === "connector-contact")).toHaveLength(4);
    const capacitor = buildParametricTemplate("electrolytic", part);
    expect(capacitor.getObjectByName("capacitor-cap")).toBeDefined();
    expect(capacitor.children.filter((c) => c.name === "capacitor-lead")).toHaveLength(2);
  });
});
