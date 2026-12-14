import {validCurrentProfile,validSourceCapacity} from './current-bounds';
import type {LoadCurrentProfile,SourceCurrentCapacity} from '../../../../shared/contracts/current-bounds';
import { BadRequestException } from "@nestjs/common";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
export type AnalysisConditions = {
  componentVariants?: Record<string, string>;
  firmwareLibraries?: Record<string, string[]>;
  virtualProfiles?:boolean;
  boardPowerModes?:Record<string,"usb"|"external"|"off"|"unknown">;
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
  measuredPinVoltagesV?: Record<string,Record<string,number>>;
  inputPullups?: Record<string,string[]>;
  uartBaud?: Record<string,number>;
  driverOutputStates?: Record<string,Record<string,"high"|"low"|"high-impedance">>;
  interfaceModes?: Record<string,"lcd4-write"|"lcd4-read"|"i2c"|"spi">;
  pinFunctions?: Record<string, Record<string, string>>;
  i2cAddresses?: Record<string, number>;
  busFrequencyHz?: number;
  busCapacitancePf?: number;
  loadCurrentsA?: Record<string, { min: number; max: number; operatingCondition: string }>;
  sourceLimitsA?: Record<string, number>;
  timingOperatingPoints?:Record<string,{controllerSupplyV:number;temperatureC:number;reference:string}>;
  currentProfilesA?:Record<string,LoadCurrentProfile>;
  sourceCapacitiesA?:Record<string,SourceCurrentCapacity>;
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
      "firmwareLibraries",
      "virtualProfiles",
      "boardPowerModes",
      "componentParameters",
      "externalBoardPower",
      "pinFunctions",
      "interfaceModes",
      "inputPullups",
      "measuredPinVoltagesV",
      "uartBaud",
      "driverOutputStates",
      "i2cAddresses",
      "busFrequencyHz",
      "busCapacitancePf",
      "loadCurrentsA",
      "currentProfilesA",
      "sourceCapacitiesA",
      "timingOperatingPoints",
      "sourceLimitsA",
      "resistorPowerW",
      "highImpedanceInputs",
    ];
  if (Object.keys(c).some((k) => !allowed.includes(k))) return bad();
  const parts = new Set(data.parts.map((p) => p.id));
  let count = 0;
  for (const [field, v] of Object.entries(c)) {
    if(field==='virtualProfiles'){if(typeof v!=='boolean')return bad();continue;}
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
          typeof x["source"] !== "string" ||
          !x["source"].trim() ||
          x["source"].length > 200 ||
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
          typeof x["supplyMinV"] === "number" &&
          typeof x["supplyMaxV"] === "number" &&
          x["supplyMinV"] > x["supplyMaxV"]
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
          x["entry"] !== "usb" ||
          x["voltageV"] !== 5 ||
          typeof x["currentLimitA"] !== "number" ||
          !Number.isFinite(x["currentLimitA"]) ||
          x["currentLimitA"] <= 0 ||
          x["currentLimitA"] > 5 ||
          typeof x["operatingCondition"] !== "string" ||
          !x["operatingCondition"].trim() ||
          x["operatingCondition"].length > 200
        )
          return bad();
      } else if(field==='measuredPinVoltagesV'){
        if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([pin,v])=>pin.length>80||typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1000))return bad();
      } else if(field==='inputPullups'){
        if(!Array.isArray(value)||value.length>100||!value.every(x=>typeof x==='string'&&x['length']<=80))return bad();
      } else if(field==='uartBaud'){
        if(typeof value!=='number'||!Number.isInteger(value)||value<1||value>10000000)return bad();
      } else if(field==='driverOutputStates'){
        const part=data.parts.find(p=>p.id===id)!;
        if(!['l298n','tb6600'].includes(part.type)||!value||typeof value!=='object'||Array.isArray(value))return bad();
        for(const [pin,state] of Object.entries(value)){if(!/^(OUT[1-4]|A[+-]|B[+-])$/.test(pin)||!['high','low','high-impedance'].includes(String(state)))return bad();}
      } else if(field==='interfaceModes'){
        const model=data.parts.find(p=>p.id===id)!.type;if(!['lcd4-write','lcd4-read','i2c','spi'].includes(String(value))||String(value).startsWith('lcd4-')&&model!=='lcd-1602')return bad();
      } else if(field==='boardPowerModes'){
        if(!['usb','external','off','unknown'].includes(String(value)))return bad();
      } else if (field === "firmwareLibraries") {
        if (!Array.isArray(value) || value.length>10 || !value.every(x=>x==="arduino-servo-avr-1.2.2")) return bad();
        if (value.length && !["arduino-uno","arduino-nano","arduino-mega"].includes(data.parts.find(p=>p.id===id)!.type)) return bad();
      } else if (field === "pinFunctions") {
        if (!value || typeof value !== "object" || Array.isArray(value)) return bad();
        for (const [pin, fn] of Object.entries(value)) {
          if (
            ++count > 2000 ||
            pin.length > 80 ||
            ![
              "gpio-input",
              "gpio-output",
              "gpio-bidirectional",
              "pwm",
              "software-pwm",
              "servo-control",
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
      } else if (field === "timingOperatingPoints") {
        const x=value as Record<string,unknown>;if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).some(k=>!["controllerSupplyV","temperatureC","reference"].includes(k))||typeof x['controllerSupplyV']!=="number"||!Number.isFinite(x['controllerSupplyV'])||x['controllerSupplyV']<=0||x['controllerSupplyV']>1000||typeof x['temperatureC']!=="number"||!Number.isFinite(x['temperatureC'])||x['temperatureC']< -273.15||x['temperatureC']>300||typeof x['reference']!=="string"||!x['reference'].trim()||x['reference'].length>200)return bad();
      } else if (field === "currentProfilesA") {
        if(!validCurrentProfile(value))return bad();
        if(value.relayChannels){const type=data.parts.find(p=>p.id===id)?.type,limit=type==="relay-2"?2:type==="relay-8"?8:0;if(!limit||Object.keys(value.relayChannels).some(key=>Number(key.slice(2))>limit))return bad();}
      } else if (field === "sourceCapacitiesA") {
        if(data.parts.find(p=>p.id===id)?.type!=="power-source"||!validSourceCapacity(value))return bad();
      } else if (field === "loadCurrentsA") {
        const x = value as Record<string, unknown>;
        if (
          !x ||
          typeof x !== "object" ||
          Array.isArray(x) ||
          Object.keys(x).some((k) => !["min", "max", "operatingCondition"].includes(k)) ||
          typeof x["min"] !== "number" ||
          typeof x["max"] !== "number" ||
          !Number.isFinite(x["min"]) ||
          !Number.isFinite(x["max"]) ||
          x["min"] < 0 ||
          x["max"] < x["min"] ||
          x["max"] > 1000 ||
          typeof x["operatingCondition"] !== "string" ||
          !x["operatingCondition"].trim() ||
          x["operatingCondition"].length > 200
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
      ? v['map'](clean)
      : v && typeof v === "object"
        ? Object.assign(
            Object.create(null),
            Object.fromEntries(Object.entries(v).map(([key, x]) => [key, clean(x)])),
          )
        : v;
  return clean(c) as AnalysisConditions;
}
