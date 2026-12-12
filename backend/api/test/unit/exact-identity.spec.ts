import { assessIdentity, isPlaceholderManufacturer, modelTokens } from "../../src/suggest/exact-identity";
import { validateAiSuggestions, validateCorrection } from "../../src/suggest/validate";
import { findCatalogIdentityMatches } from "../../src/generated-catalog/catalog-identity";
import { modelMatchesRequest } from "../../src/generated-catalog/generated-catalog.service";

describe("exact component identity", () => {
  it.each([
    ["Espressif ESP32-WROOM-32E", "Espressif"],
    ["Texas Instruments NE555P", ""],
    ["DS18B20", ""],
    ["HC-SR04", ""],
    ["Toshiba TB6612FNG", "Toshiba"],
    ["LM7805CT", ""],
    ["Arduino Nano", "Arduino"],
    ["Arduino Uno R3", ""],
    ["Raspberry Pi 4 Model B", ""],
    ["1N4007", ""],
  ])("accepts %s", (identity, manufacturer) => {
    expect(assessIdentity(identity, "model", manufacturer).exact).toBe(true);
  });

  it.each([
    "Microcontroller", "Temperature Sensor", "Water Pump", "Motor Driver", "Power Supply", "Relay Module",
    "12V Water Pump", "Temperature Sensor V2", "5V 2-Channel Relay Module", "I2C LCD Module", "NEMA 17 Stepper Motor",
    "ESP32-XXXX", "Generic DC Motor 12V", "Arduino Uno compatible board", "Sensor TBD", "Model 123",
  ])("rejects generic or disguised identity %s", (identity) => {
    expect(assessIdentity(identity).exact).toBe(false);
  });

  it("requires a product word beyond the manufacturer name", () => {
    expect(assessIdentity("Adafruit Temperature Sensor", "model", "Adafruit").exact).toBe(false);
    expect(assessIdentity("Bosch Sensor Module", "model", "Bosch").exact).toBe(false);
  });

  it("requires value and rating or package for standard passives", () => {
    expect(assessIdentity("220 Ω ±5% 1/4 W carbon film resistor, axial", "passive").exact).toBe(true);
    expect(assessIdentity("100 µF 25 V electrolytic capacitor, radial", "passive").exact).toBe(true);
    expect(assessIdentity("5 mm red LED", "passive").exact).toBe(true);
    expect(assessIdentity("Male-to-male jumper wires 22 AWG 20 cm", "passive").exact).toBe(true);
    expect(assessIdentity("Resistor", "passive")).toMatchObject({ exact: false, reason: "passive-missing-value" });
    expect(assessIdentity("220Ω resistor", "passive")).toMatchObject({ exact: false, reason: "passive-missing-rating" });
    expect(assessIdentity("100 µF capacitor", "passive")).toMatchObject({ exact: false, reason: "passive-missing-rating" });
    // A sensor cannot be declared a passive to skip the model-number rule.
    expect(assessIdentity("Temperature sensor 10 mm 5 V", "passive")).toMatchObject({ exact: false, reason: "passive-not-a-passive" });
  });

  it("extracts model numbers but not ratings, interfaces or versions", () => {
    expect(modelTokens("Toshiba TB6612FNG 2.7-5.5V I2C V2 12V 100uF 16x2")).toEqual(["tb6612fng"]);
    expect(isPlaceholderManufacturer("Generic")).toBe(true);
    expect(isPlaceholderManufacturer("Toshiba")).toBe(false);
  });

  it("matches an extraction only to the requested variant", () => {
    expect(modelMatchesRequest("Texas Instruments NE555P", "NE555P")).toBe(true);
    expect(modelMatchesRequest("NE555P", "NE555")).toBe(false);
    expect(modelMatchesRequest("NE555", "NE555P")).toBe(false);
    expect(modelMatchesRequest("Espressif ESP32-WROOM-32E", "ESP32-WROOM-32E")).toBe(true);
    expect(modelMatchesRequest("ESP32-WROOM-32E", "ESP32-WROOM-32")).toBe(false);
  });
});

describe("recommendation validation", () => {
  const item = (identity: string, extra: Record<string, unknown> = {}) => ({
    name: identity, identity, identityKind: "model", manufacturer: "", modelNumber: "",
    specifications: [{ label: "Supply", value: "5 V" }], compatibility: [], quantity: 1, role: "Role", reason: "Reason", ...extra,
  });

  it("keeps the response item shape and moves metadata to details", () => {
    const result = validateAiSuggestions({ language: "en", summary: "", parts: [], missing: [item("HC-SR04", { name: "Ultrasonic sensor", manufacturer: "Unknown", modelNumber: "HC-SR04", compatibility: ["5 V logic", "https://evil.example"] })] }, "x", [])!;
    expect(result.missing).toEqual([{ name: "HC-SR04", identity: "HC-SR04", quantity: 1, role: "Role", reason: "Reason" }]);
    expect(result.details[0]).toMatchObject({ manufacturer: null, modelNumber: "HC-SR04", compatibility: ["5 V logic"] });
  });

  it("rejects missing specifications, links and over-long identities for correction", () => {
    const result = validateAiSuggestions({ language: "en", summary: "", parts: [], missing: [
      item("DS18B20", { specifications: [] }), item("https://shop.example/ds18b20", { name: "Shop link" }), item(`DS18B20 ${"x".repeat(130)}`), { name: "broken" },
    ] }, "x", [])!;
    expect(result.missing).toEqual([]);
    expect(result.rejected.map((r) => r.rule)).toEqual(["missing-specifications", "identity-link", "identity-too-long"]);
    expect(result.dropped).toBe(1);
  });

  it("merges duplicate identities", () => {
    const result = validateAiSuggestions({ language: "en", summary: "", parts: [], missing: [item("DS18B20", { quantity: 2 }), item("ds18b20", { quantity: 3, role: "Other" })] }, "x", [])!;
    expect(result.missing).toEqual([expect.objectContaining({ identity: "DS18B20", quantity: 5, role: "Role · Other" })]);
  });

  it("accepts only corrections for the rejected items", () => {
    const rejected = [{ name: "Temperature Sensor", identity: "Temperature Sensor", rule: "generic" }];
    const result = validateCorrection({ missing: [
      { replaces: "Something else", ...item("HC-SR04") },
      { replaces: "Temperature Sensor", ...item("Thermal Probe") },
      { replaces: "Temperature Sensor", ...item("DS18B20") },
    ] }, rejected)!;
    expect(result.accepted.map((a) => a.item.identity)).toEqual(["DS18B20"]);
    expect(result.unresolved).toEqual([]);
    expect(validateCorrection({ missing: [] }, rejected)!.unresolved).toEqual(rejected);
    expect(validateCorrection("bad", rejected)).toBeNull();
  });
});

describe("catalog identity reuse", () => {
  const db = (rows: unknown[]) => ({ $queryRaw: jest.fn(async (..._args: unknown[]) => rows) as any });
  it("matches names and exact model numbers without mixing variants", async () => {
    const stored = { key: "generated-1", name_en: "Maxim DS18B20 TO-92", name_ar: "x", direct: false, model: "DS18B20" };
    expect(await findCatalogIdentityMatches(db([stored]), "DS18B20")).toEqual([{ key: "generated-1", nameEn: "Maxim DS18B20 TO-92", nameAr: "x" }]);
    expect(await findCatalogIdentityMatches(db([stored]), "Maxim DS18B20")).toHaveLength(1);
    expect(await findCatalogIdentityMatches(db([stored]), "DS18B20 waterproof probe")).toEqual([]);
    expect(await findCatalogIdentityMatches(db([{ ...stored, model: "Unverified" }]), "DS18B20")).toEqual([]);
    expect(await findCatalogIdentityMatches(db([{ ...stored, direct: true }]), "anything")).toHaveLength(1);
  });
  it("passes the request's model numbers to the query and returns several matches for the caller to reject", async () => {
    const client = db([
      { key: "a", name_en: "A", name_ar: "A", direct: true, model: null },
      { key: "b", name_en: "B", name_ar: "B", direct: true, model: null },
    ]);
    expect(await findCatalogIdentityMatches(client, "Texas Instruments NE555P")).toHaveLength(2);
    const values = (client.$queryRaw.mock.calls[0] as unknown[]).slice(1);
    expect(values).toContainEqual(["ne555p"]);
    expect(values).toContain("texasinstrumentsne555p");
  });
});
