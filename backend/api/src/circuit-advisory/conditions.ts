import { BadRequestException } from "@nestjs/common";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
export type AnalysisConditions = {
  componentVariants?: Record<string, string>;
  componentParameters?: Record<
    string,
    {
      source: string;
      supplyMinV?: number;
      supplyMaxV?: number;
      logicNominalV?: number;
      inputCurrentMaxA?: number;
      outputCurrentMaxA?: number;
      ratedPowerW?: number;
      powerInputPins?: string[];
    }
  >;
  externalBoardPower?: Record<
    string,
    { entry: "usb"; voltageV: number; currentLimitA: number; operatingCondition: string }
  >;
  pinFunctions?: Record<string, Record<string, string>>;
  i2cAddresses?: Record<string, number>;
  busFrequencyHz?: number;
  busCapacitancePf?: number;
  loadCurrentsA?: Record<string, { min: number; max: number; operatingCondition: string }>;
  sourceLimitsA?: Record<string, number>;
  resistorPowerW?: Record<string, number>;
  highImpedanceInputs?: Record<string, string[]>;
};
export function validateConditions(raw: unknown, data: ArchiveData): AnalysisConditions {
  if (raw === undefined) return {};
  const bad = (): never => {
    throw new BadRequestException("Invalid or unbound electrical analysis conditions");
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad();
  const c = raw as Record<string, unknown>,
    allowed = [
      "componentVariants",
      "componentParameters",
      "externalBoardPower",
      "pinFunctions",
      "i2cAddresses",
      "busFrequencyHz",
      "busCapacitancePf",
      "loadCurrentsA",
      "sourceLimitsA",
      "resistorPowerW",
      "highImpedanceInputs",
    ];
  if (Object.keys(c).some((k) => !allowed.includes(k))) return bad();
  const parts = new Set(data.parts.map((p) => p.id));
  let count = 0;
  for (const [field, v] of Object.entries(c)) {
    if (["busFrequencyHz", "busCapacitancePf"].includes(field)) {
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 1e9) return bad();
      continue;
    }
    if (!v || typeof v !== "object" || Array.isArray(v)) return bad();
    for (const [id, value] of Object.entries(v)) {
      if (++count > 2000 || !parts.has(id)) return bad();
      if (field === "componentParameters") {
        const x = value as Record<string, unknown>;
        if (
          !x ||
          typeof x !== "object" ||
          Array.isArray(x) ||
          typeof x.source !== "string" ||
          !x.source.trim() ||
          x.source.length > 200 ||
          Object.keys(x).some(
            (k) =>
              ![
                "source",
                "supplyMinV",
                "supplyMaxV",
                "logicNominalV",
                "inputCurrentMaxA",
                "outputCurrentMaxA",
                "ratedPowerW",
                "powerInputPins",
              ].includes(k),
          )
        )
          return bad();
        for (const [key, n] of Object.entries(x)) {
          if (key === "source") continue;
          if (key === "powerInputPins") {
            if (
              !Array.isArray(n) ||
              n.length > 100 ||
              !n.every((p) => typeof p === "string" && p.length <= 80)
            )
              return bad();
            continue;
          }
          if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1000) return bad();
        }
        if (
          typeof x.supplyMinV === "number" &&
          typeof x.supplyMaxV === "number" &&
          x.supplyMinV > x.supplyMaxV
        )
          return bad();
      } else if (field === "componentVariants") {
        if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) return bad();
      } else if (field === "externalBoardPower") {
        const x = value as Record<string, unknown>;
        const board = data.parts.find((p) => p.id === id);
        if (
          !board ||
          ![
            "arduino-uno",
            "arduino-nano",
            "arduino-mega",
            "esp32",
            "esp8266",
            "raspberry-pi-4",
          ].includes(board.type) ||
          !x ||
          typeof x !== "object" ||
          Array.isArray(x) ||
          Object.keys(x).some(
            (k) => !["entry", "voltageV", "currentLimitA", "operatingCondition"].includes(k),
          ) ||
          x.entry !== "usb" ||
          x.voltageV !== 5 ||
          typeof x.currentLimitA !== "number" ||
          !Number.isFinite(x.currentLimitA) ||
          x.currentLimitA <= 0 ||
          x.currentLimitA > 5 ||
          typeof x.operatingCondition !== "string" ||
          !x.operatingCondition.trim() ||
          x.operatingCondition.length > 200
        )
          return bad();
      } else if (field === "pinFunctions") {
        if (!value || typeof value !== "object" || Array.isArray(value)) return bad();
        for (const [pin, fn] of Object.entries(value)) {
          if (
            ++count > 2000 ||
            pin.length > 80 ||
            ![
              "gpio-input",
              "gpio-output",
              "pwm",
              "adc",
              "i2c-sda",
              "i2c-scl",
              "spi-mosi",
              "spi-miso",
              "spi-sck",
              "spi-cs",
              "uart-tx",
              "uart-rx",
            ].includes(String(fn))
          )
            return bad();
        }
      } else if (field === "highImpedanceInputs") {
        if (
          !Array.isArray(value) ||
          value.length > 100 ||
          !value.every((n) => typeof n === "string" && n.length <= 80)
        )
          return bad();
      } else if (field === "loadCurrentsA") {
        const x = value as Record<string, unknown>;
        if (
          !x ||
          typeof x !== "object" ||
          Array.isArray(x) ||
          Object.keys(x).some((k) => !["min", "max", "operatingCondition"].includes(k)) ||
          typeof x.min !== "number" ||
          typeof x.max !== "number" ||
          !Number.isFinite(x.min) ||
          !Number.isFinite(x.max) ||
          x.min < 0 ||
          x.max < x.min ||
          x.max > 1000 ||
          typeof x.operatingCondition !== "string" ||
          !x.operatingCondition.trim() ||
          x.operatingCondition.length > 200
        )
          return bad();
      } else if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        (field === "i2cAddresses"
          ? !Number.isInteger(value) || value < 8 || value > 119
          : value <= 0 || value > 1000)
      )
        return bad();
    }
  }
  const clean = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(clean)
      : v && typeof v === "object"
        ? Object.assign(
            Object.create(null),
            Object.fromEntries(Object.entries(v).map(([key, x]) => [key, clean(x)])),
          )
        : v;
  return clean(c) as AnalysisConditions;
}
