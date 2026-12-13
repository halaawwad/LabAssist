import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { AnalysisConditions } from "./conditions";
import type { Model } from "./engine";
import library from "./data/wiring-circuit-library.v6.json";
export type CircuitRecipe = {
  id: string;
  controller: string;
  features: string[];
  secondHub?: { controller: string; features: string[] };
  classification: string;
  purpose: string;
  evidenceIds: string[];
  assumptions: string[];
};
export const CIRCUIT_LIBRARY = library;
const featureIds = new Set([
  "status",
  "button",
  "light",
  "setting",
  "temperature",
  "motion",
  "climate",
  "distance",
  "pressure",
  "orientation",
  "screen",
  "servo",
]);
/** Compose previously unseen supported feature sets without looking up a prewritten circuit. Prerequisites remain binding. */
export function composeFeatures(controller: string, features: string[], models: Model[]) {
  return composeRecipe(
    {
      id: "custom",
      controller,
      features,
      classification: "rule_derived",
      purpose: "Custom functional composition",
      evidenceIds: [],
      assumptions: [
        "Every exact variant, physical pin map and electrical operating envelope requires validation",
      ],
    },
    models,
  );
}
export function composeRecipe(
  recipe: CircuitRecipe,
  models: Model[],
): {
  data: ArchiveData;
  conditions: AnalysisConditions;
  namedConnections: string[][];
  prerequisites: string[];
} {
  const parts: ArchiveData["parts"] = [],
    edges: string[][] = [],
    conditions: AnalysisConditions = {
      pinFunctions: {},
      externalBoardPower: {},
      resistorPowerW: {},
      componentVariants: {},
      i2cAddresses: {},
    };
  const add = (id: string, type: string, props: Record<string, unknown> = {}) => {
    parts.push({
      id,
      type,
      modelVersion: 1,
      x: (parts.length % 8) * 2,
      z: Math.floor(parts.length / 8) * 2,
      rot: 0,
      ...props,
    });
  };
  const wire = (a: string, an: string, b: string, bn: string) => edges.push([a, an, b, bn]);
  const hub = (board: string, features: string[], prefix: string) => {
    if (new Set(features).size !== features.length || features.some((f) => !featureIds.has(f)))
      throw Error("Unknown or repeated connection pattern");
    const arduino = board.startsWith("arduino-"),
      esp = board === "esp32",
      node = board === "esp8266",
      pi = board === "raspberry-pi-4";
    if (!arduino && !esp && !node && !pi) throw Error("Unsupported controller composition");
    if (
      !arduino &&
      features.some((f) =>
        ["light", "setting", "temperature", "climate", "distance", "servo"].includes(f),
      )
    )
      throw Error("Controller/feature mapping needs an explicit supported adapter");
    const u = prefix + "controller",
      g = arduino ? "GND1" : "GND",
      v = arduino ? "5V" : "3V3";
    add(u, board);
    conditions.pinFunctions![u] = {};
    conditions.externalBoardPower![u] = {
      entry: "usb",
      voltageV: 5,
      currentLimitA: 0.5,
      operatingCondition:
        "Declared5V USB boundary; verify available current and downstream regulator/load budget",
    };
    conditions.componentVariants![u] = arduino
      ? board + "-official"
      : pi
        ? "raspberry-pi-3-model-b-plus"
        : "configured-" + board;
    const mode = (pin: string, fn: string) => {
      if (conditions.pinFunctions![u][pin]) throw Error("Controller resource collision");
      conditions.pinFunctions![u][pin] = fn;
    };
    const power = (id: string, voltage = v) => {
      wire(u, voltage, id, "VCC");
      wire(u, g, id, "GND");
    };
    const digital = (feature: string) =>
      arduino
        ? { status: "D9", button: "D2", motion: "D3" }[feature]!
        : esp
          ? { status: "GPIO25", button: "GPIO26", motion: "GPIO27" }[feature]!
          : node
            ? { status: "D5", button: "D6", motion: "D7" }[feature]!
            : { status: "GPIO17", button: "GPIO27", motion: "GPIO22" }[feature]!;
    for (const feature of features) {
      const id = prefix + feature;
      if (feature === "status") {
        const r = id + "-r";
        add(id, "led-red");
        add(r, "resistor-variable", { resistance: 1000 });
        conditions.resistorPowerW![r] = 0.25;
        conditions.componentVariants![id] = "kingbright-wp7113id";
        wire(u, digital(feature), r, "P1");
        wire(r, "P2", id, "ANODE");
        wire(id, "CATHODE", u, g);
        mode(digital(feature), "gpio-output");
      } else if (feature === "button") {
        const r = id + "-r";
        add(id, "push-button", { enabled: false });
        add(r, "resistor-10k", { resistance: 10000 });
        conditions.resistorPowerW![r] = 0.25;
        wire(u, v, id, "P1");
        wire(id, "P2", u, digital(feature));
        wire(id, "P2", r, "P1");
        wire(r, "P2", u, g);
        mode(digital(feature), "gpio-input");
      } else if (feature === "light") {
        const r = id + "-r";
        add(id, "ldr-bare");
        add(r, "resistor-10k", { resistance: 10000 });
        conditions.resistorPowerW![r] = 0.25;
        wire(u, v, id, "P1");
        wire(id, "P2", r, "P1");
        wire(r, "P2", u, g);
        wire(id, "P2", u, "A0");
        mode("A0", "adc");
      } else if (feature === "setting") {
        add(id, "potentiometer");
        wire(u, v, id, "END1");
        wire(u, g, id, "END2");
        wire(id, "WIPER", u, "A1");
        mode("A1", "adc");
      } else if (feature === "temperature") {
        add(id, "lm35");
        conditions.componentVariants![id] = "ti-lm35-basic";
        wire(u, v, id, "VS");
        wire(u, g, id, "GND");
        wire(id, "OUT", u, "A2");
        mode("A2", "adc");
      } else if (feature === "motion") {
        add(id, "pir");
        const src = id + "-supply";
        add(src, "power-source", { voltage: 5 });
        wire(src, "PLUS", id, "VCC");
        wire(src, "MINUS", id, "GND");
        wire(src, "MINUS", u, g);
        wire(id, "OUT", u, digital(feature));
        mode(digital(feature), "gpio-input");
      } else if (feature === "climate") {
        const r = id + "-r";
        add(id, "dht22");
        add(r, "resistor-10k", { resistance: 10000 });
        conditions.resistorPowerW![r] = 0.25;
        conditions.componentVariants![id] = "adafruit-guide-dht22";
        power(id);
        wire(id, "DATA", u, "D4");
        wire(r, "P1", id, "VCC");
        wire(
          r,
          "P2",
          id,
          "DATA",
        ); /* DHT direction changes during a transaction; do not pretend it is a fixed output. */
      } else if (feature === "distance") {
        add(id, "hc-sr04");
        conditions.componentVariants![id] = "elecfreaks-hcsr04";
        power(id);
        wire(u, "D5", id, "TRIG");
        wire(id, "ECHO", u, "D6");
        mode("D5", "gpio-output");
        mode("D6", "gpio-input");
      } else if (feature === "servo") {
        add(id, "sg90");
        const src = id + "-supply";
        add(src, "power-source", { voltage: 4.8 });
        wire(src, "PLUS", id, "VCC");
        wire(src, "MINUS", id, "GND");
        wire(src, "MINUS", u, g);
        wire(u, "D10", id, "SIGNAL");
        mode("D10", "gpio-output"); /* Servo timing is not assumed equivalent to analogWrite PWM. */
      } else {
        const type =
          feature === "pressure" ? "bmp280" : feature === "orientation" ? "mpu6050" : "oled";
        add(id, type);
        power(id, "3V3");
        const sda = arduino
          ? board === "arduino-mega"
            ? "D20"
            : "A4"
          : esp
            ? "GPIO21"
            : node
              ? "D2"
              : "GPIO2_SDA";
        const scl = arduino
          ? board === "arduino-mega"
            ? "D21"
            : "A5"
          : esp
            ? "GPIO22"
            : node
              ? "D1"
              : "GPIO3_SCL";
        wire(u, sda, id, "SDA");
        wire(u, scl, id, "SCL");
        conditions.pinFunctions![u][sda] = "i2c-sda";
        conditions.pinFunctions![u][scl] = "i2c-scl";
        // Address and pull-ups are not invented from a generic module name. They stay prerequisites.
      }
    }
    return { id: u, g };
  };
  const first = hub(recipe.controller, recipe.features, "a-");
  if (recipe.secondHub) {
    const second = hub(recipe.secondHub.controller, recipe.secondHub.features, "b-");
    if (recipe.controller !== "arduino-mega" || recipe.secondHub.controller !== "arduino-mega")
      throw Error("Unsupported multi-controller link");
    wire(first.id, "D14", second.id, "D15");
    wire(first.id, "D15", second.id, "D14");
    wire(first.id, first.g, second.id, second.g);
    for (const id of [first.id, second.id]) {
      conditions.pinFunctions![id].D14 = "uart-tx";
      conditions.pinFunctions![id].D15 = "uart-rx";
    }
  }
  const map = new Map(models.map((m) => [m.id + ":" + m.version, m]));
  const endpoint = (id: string, name: string) => {
    const part = parts.find((p) => p.id === id)!;
    const pin = map
      .get(part.type + ":" + (part.modelVersion ?? 1))
      ?.pins.find((p) => p.name === name);
    if (!pin) throw Error("Unresolved canonical endpoint " + id + ":" + name);
    return { partId: id, pin: pin.index, pinName: name };
  };
  const data: ArchiveData = {
    parts,
    wires: edges.map(([a, an, b, bn], i) => ({
      id: "wire-" + i,
      from: endpoint(a, an),
      to: endpoint(b, bn),
      type: "power",
      gauge: 22,
      color: "#526443",
    })),
  };
  return { data, conditions, namedConnections: edges, prerequisites: recipe.assumptions };
}
export function retrieveCompositions(models: string[], limit = 3): CircuitRecipe[] {
  const used = new Set(models);
  const wanted: Record<string, string> = {
    "led-red": "status",
    "push-button": "button",
    "ldr-bare": "light",
    potentiometer: "setting",
    lm35: "temperature",
    pir: "motion",
    dht22: "climate",
    "hc-sr04": "distance",
    bmp280: "pressure",
    mpu6050: "orientation",
    oled: "screen",
    sg90: "servo",
  };
  const features = new Set(models.map((m) => wanted[m]).filter(Boolean));
  return (library.configurations as CircuitRecipe[])
    .filter(
      (r) => used.has(r.controller) && r.features.every((f) => features.has(f)) && !r.secondHub,
    )
    .sort((a, b) => b.features.length - a.features.length || a.id.localeCompare(b.id))
    .slice(0, limit);
}
