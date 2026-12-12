/**
 * Deterministic checks for "is this a specific, commercially identifiable component?".
 *
 * Gemini is asked for exact models, but its answer is never trusted on its own: a
 * recommendation is accepted only when its identity carries a real model token (for
 * example NE555P, ESP32-WROOM-32E, HC-SR04) or, for a standard passive part, a value
 * plus the rating/package details that make it purchasable. These rules cannot prove a
 * model exists; that is established later from documents when the student presses
 * Generate. They reject generic names and generic names disguised as models.
 */

export type IdentityKind = "model" | "passive";

export interface IdentityAssessment {
  exact: boolean;
  /** Machine-readable rule name when `exact` is false. */
  reason?:
    | "empty"
    | "placeholder"
    | "generic"
    | "passive-not-a-passive"
    | "passive-missing-value"
    | "passive-missing-rating";
  /** Model-number tokens found in the identity (lower-case, compact). */
  modelTokens: string[];
}

/** Lower-case alphanumerics only: "ESP32-WROOM-32E" and "esp32 wroom 32e" compare equal. */
export const compactIdentity = (value: string) =>
  value.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Words that describe a kind of part rather than a specific product. */
const GENERIC_WORDS = new Set(
  (
    "a an and the of for with in on to by type kind model version series unit device component part parts item " +
    "generic standard common basic simple typical any various assorted universal compatible equivalent clone " +
    "mini micro small large big tiny high low precision digital analog analogue smart new " +
    "microcontroller controller mcu cpu processor board dev development kit shield module breakout carrier " +
    "sensor sensors detector transducer probe element meter " +
    "temperature humidity pressure gas smoke flame light ambient soil moisture water level flow rain sound " +
    "microphone vibration motion pir infrared ir ultrasonic distance proximity touch capacitive force weight load " +
    "cell scale accelerometer gyroscope gyro imu compass magnetometer hall current voltage color colour heart rate " +
    "pulse gps gnss camera rfid nfc reader card sd memory clock real time rtc " +
    "motor motors dc ac brushless brushed stepper servo gear gearbox geared vibration pump pumps valve solenoid " +
    "actuator fan blower heater heating peltier cooling driver drivers h-bridge bridge " +
    "relay relays switch switches button buttons push tactile toggle slide rotary encoder potentiometer pot trimmer " +
    "joystick keypad keyboard " +
    "display screen lcd oled tft led leds rgb matrix segment seven indicator lamp bulb strip " +
    "buzzer speaker piezo amplifier audio " +
    "power supply supplies source adapter charger charging battery batteries pack holder rechargeable lithium ion li " +
    "polymer lipo alkaline solar panel regulator converter buck boost step down up linear switching ldo " +
    "wireless wifi wi-fi bluetooth ble radio rf transceiver transmitter receiver antenna lora zigbee " +
    "resistor resistors capacitor capacitors inductor inductors diode diodes transistor transistors mosfet ic chip " +
    "timer op-amp opamp comparator crystal oscillator fuse " +
    "wire wires jumper jumpers cable cables lead leads connector connectors terminal terminals header headers pin pins " +
    "socket sockets plug jack barrel usb breadboard perfboard pcb protoboard prototype prototyping " +
    "tube tubing hose pipe enclosure case box housing mount bracket screw screws nut nuts standoff standoffs heat sink heatsink " +
    "waterproof submersible outdoor industrial mechanical electronic electrical electric through hole smd " +
    "حساس محرك مضخة شاشة بطارية متحكم لوحة مقاومة مكثف"
  ).split(/\s+/),
);

/** Quantities and ratings: 5V, 12VDC, 2A, 10k, 100uF, 5mm, 2-channel, 16x2, 1/4W, ±5%. */
const UNIT_TOKEN =
  /^[±+-]?\d+(?:[.,/]\d+)?(?:x\d+(?:\.\d+)?)?(?:-?(?:v|vdc|vac|a|ma|ua|w|mw|kw|k|kohm|m|mohm|r|ohm|ohms|ω|Ω|kω|kΩ|uf|µf|μf|nf|pf|mf|f|h|mh|uh|µh|mah|ah|wh|mm|cm|m|in|inch|ft|g|kg|hz|khz|mhz|ghz|rpm|ch|channel|channels|way|ways|pin|pins|p|bit|bits|kb|mb|gb|tb|db|dbm|c|°c|%|pcs|pc|s|awg|lm|lux|psi|bar|kpa|l|ml|lpm|l\/min|deg|°|x|mp|fps|ppm|tie|points?))?$/i;
/** Version suffixes are weak: "Temperature Sensor V2" is still generic. */
const VERSION_TOKEN = /^(?:v|r|rev|mk|gen|ver)\.?\d+(?:\.\d+)?[a-z]?$/i;
/** Interface, standard and rating names that look like model numbers but are not. */
const STANDARD_TOKEN =
  /^(?:i2c|i²c|iic|spi|uart|usb\d?(?:\.\d)?|usb-?c|type-?c|rs\d{3}|can\d?|1-?wire|onewire|ip\d{2}|nema\d{1,2}|bt\d(?:\.\d)?|ble\d(?:\.\d)?|wifi\d|802\.11\w*|2\.4g(?:hz)?|5g(?:hz)?|3d|2d|4k|1080p|720p|cat\d\w?|18650|21700|14500|aa|aaa|9v|m\d(?:\.\d)?|dc\d+|ac\d+|to-?\d{2,3}|sot-?\d{2,3}|dip-?\d{1,2}|soic-?\d{1,2}|qfn-?\d{1,2}|tqfp-?\d{1,3}|0402|0603|0805|1206|2512)$/i;
const PLACEHOLDER =
  /x{3,}|\?|\b(?:tbd|tba|n\/a|unknown|unspecified|example|sample|placeholder|generic|equivalent|any|various|similar|compatible|clone)\b/i;

function tokens(identity: string) {
  return identity
    .normalize("NFKC")
    .split(/[\s,;()[\]{}]+/)
    .map((token) => token.replace(/^[^\p{L}\p{N}±]+|[^\p{L}\p{N}%°Ωω]+$/gu, ""))
    .filter(Boolean);
}

/** A token such as NE555P, ESP32-WROOM-32E, HC-SR04, 28BYJ-48, LM7805CT, 1N4007. */
export function isModelToken(token: string) {
  const plain = token.replace(/[^\p{L}\p{N}]/gu, "");
  if (plain.length < 3) return false;
  if (!/[a-z]/i.test(plain) || !/\d/.test(plain)) return false;
  if (UNIT_TOKEN.test(token) || UNIT_TOKEN.test(plain)) return false;
  if (VERSION_TOKEN.test(token) || STANDARD_TOKEN.test(token) || STANDARD_TOKEN.test(plain)) return false;
  return true;
}

/** Strong model-number tokens of an identity, compacted. */
export function modelTokens(identity: string) {
  return [...new Set(tokens(identity).filter(isModelToken).map(compactIdentity))];
}

const PASSIVE_WORD =
  /\b(?:resistors?|capacitors?|inductors?|leds?|potentiometers?|trimmers?|jumpers?|wires?|cables?|breadboards?|perfboards?|headers?|pins?|crystals?|fuses?|terminal blocks?|tubing|tubes?|hoses?|standoffs?|screws?|heat ?sinks?|push ?buttons?|tactile switch(?:es)?|battery holders?|diodes?)\b/i;
const RESISTANCE = /\d+(?:[.,]\d+)?\s*(?:[kKmMR]\s*(?:Ω|Ω|ohms?)?|(?:Ω|Ω|ohms?))(?![a-z])|\b\d+[kKmMR]\d+\b/;
const CAPACITANCE = /\d+(?:[.,]\d+)?\s*(?:p|n|u|µ|μ|m)F\b/i;
const VOLTAGE = /\d+(?:[.,]\d+)?\s*V(?:DC|AC)?\b/i;
const POWER = /(?:\d+(?:[.,]\d+)?|\d+\/\d+)\s*W\b/i;
const TOLERANCE = /[±+-]\s*\d+(?:[.,]\d+)?\s*%/;
const PACKAGE =
  /\b(?:axial|radial|through[- ]?hole|tht|smd|smt|0201|0402|0603|0805|1206|1210|2512|to-?92|to-?220|do-?41|dip|electrolytic|ceramic|film|tantalum|carbon|metal film|mlcc)\b/i;
const LED_SIZE = /\b\d+(?:\.\d+)?\s*mm\b|\b(?:0603|0805|1206|plcc|5050|3528|2835)\b/i;
const COLOR = /\b(?:red|green|blue|yellow|white|warm white|orange|amber|pink|purple|uv|rgb|infrared|ir)\b/i;
const QUANTITY_SPEC = /\d+(?:[.,]\d+)?[\s-]*(?:mm|cm|m|awg|pins?|ways?|positions?|tie[- ]?points?|holes?|a|v|ma|mhz|khz|hz|pf|nf|uf|µf|Ω|ohms?|k|w)\b/gi;

function assessPassive(identity: string): IdentityAssessment {
  const base = { modelTokens: modelTokens(identity) };
  if (!PASSIVE_WORD.test(identity)) return { exact: false, reason: "passive-not-a-passive", ...base };
  if (/\bresistors?\b/i.test(identity)) {
    if (!RESISTANCE.test(identity)) return { exact: false, reason: "passive-missing-value", ...base };
    if (!POWER.test(identity) && !TOLERANCE.test(identity) && !PACKAGE.test(identity))
      return { exact: false, reason: "passive-missing-rating", ...base };
    return { exact: true, ...base };
  }
  if (/\bcapacitors?\b/i.test(identity)) {
    if (!CAPACITANCE.test(identity)) return { exact: false, reason: "passive-missing-value", ...base };
    if (!VOLTAGE.test(identity)) return { exact: false, reason: "passive-missing-rating", ...base };
    return { exact: true, ...base };
  }
  if (/\bleds?\b/i.test(identity)) {
    if (!LED_SIZE.test(identity)) return { exact: false, reason: "passive-missing-value", ...base };
    if (!COLOR.test(identity)) return { exact: false, reason: "passive-missing-rating", ...base };
    return { exact: true, ...base };
  }
  if (/\b(?:potentiometers?|trimmers?)\b/i.test(identity)) {
    if (!RESISTANCE.test(identity)) return { exact: false, reason: "passive-missing-value", ...base };
    return { exact: true, ...base };
  }
  // Wires, headers, breadboards, crystals, fuses, tubing...: two quantitative details
  // (for example "22 AWG, 20 cm" or "40-pin, 2.54 mm pitch").
  const specs = identity.match(QUANTITY_SPEC) ?? [];
  if (specs.length < 2) return { exact: false, reason: "passive-missing-value", ...base };
  return { exact: true, ...base };
}

/**
 * Decides whether `identity` is a specific component.
 * - `model`: needs a model-number token (NE555P), or a named product line with at
 *   least one non-generic word that is not just the manufacturer's name and, if it has
 *   no model number, a version/number token or two such words ("Arduino Nano",
 *   "Raspberry Pi 4 Model B"). "Temperature Sensor V2" and "12V Water Pump" fail.
 * - `passive`: a standard passive described by value plus rating or package.
 */
export function assessIdentity(
  identity: string,
  kind: IdentityKind = "model",
  manufacturer = "",
): IdentityAssessment {
  const text = identity.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (text.length < 2) return { exact: false, reason: "empty", modelTokens: [] };
  if (PLACEHOLDER.test(text)) return { exact: false, reason: "placeholder", modelTokens: modelTokens(text) };
  if (kind === "passive") return assessPassive(text);
  const strong = modelTokens(text);
  if (strong.length) return { exact: true, modelTokens: strong };
  const maker = new Set(tokens(manufacturer).map((token) => token.toLowerCase()));
  const words = tokens(text);
  const distinctive = words.filter((word) => {
    const lower = word.toLowerCase();
    if (GENERIC_WORDS.has(lower) || maker.has(lower)) return false;
    if (UNIT_TOKEN.test(word) || STANDARD_TOKEN.test(word) || VERSION_TOKEN.test(word) || /^\d+$/.test(word)) return false;
    return /\p{L}{2,}/u.test(word);
  });
  // With a named manufacturer, one product word beyond the brand is required
  // ("Arduino" + "Nano"). Without one, the first distinctive word is probably the
  // brand itself, so a second product word is required ("Raspberry Pi 4").
  const needed = maker.size ? 1 : 2;
  if (distinctive.length >= needed) return { exact: true, modelTokens: [] };
  return { exact: false, reason: "generic", modelTokens: [] };
}

/** Manufacturer names that mean "no manufacturer" are dropped instead of being shown. */
export const isPlaceholderManufacturer = (value: string) =>
  !value.trim() || /^(?:generic|unknown|unbranded|various|n\/a|none|oem|china|chinese|no ?name|multiple|any|-)$/i.test(value.trim());
