import * as THREE from "three";
import type { PartDef } from "@/lib/lab/catalog";
import { buildModel } from "@/lib/lab/models";
import { normalizeGeneratedDefinition } from "../../../../shared/lab/generatedComponent";
import { provisionalSpec } from "../../../../backend/api/src/generated-catalog/best-effort";
import { customPartDefinition } from "../../../../backend/api/src/generated-catalog/aipm-parts";

/** Provisional best-effort models must render with the existing builders, never as "unavailable". */
describe("best-effort provisional models in the production model factory", () => {
  it.each([
    ["Acme Capacitive Soil Moisture Sensor V2", ["Dimensions: 3.86 x 0.905 inches (L x W)"]],
    ["Maker 1.3 inch OLED display SSD1306", []],
    ["Acme ESP32 DevKit V1", ["Board size: 51 x 28 mm"]],
    ["Acme 5V DC water pump P10", []],
    ["Acme widget X100", []],
  ])("renders %s as a sized generic body with no terminals", (name, texts) => {
    const { spec } = provisionalSpec(name, texts);
    const definition = normalizeGeneratedDefinition({
      ...customPartDefinition({ id: "generated-best-effort", name, spec }),
      spec,
    } as unknown as PartDef);
    expect(definition.pins).toEqual([]);
    const model = buildModel(definition);
    expect(model.userData["modelUnavailable"]).toBeFalsy();
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    expect([size.x, size.y, size.z].every((v) => Number.isFinite(v) && v > 0)).toBe(true);
  });
});
