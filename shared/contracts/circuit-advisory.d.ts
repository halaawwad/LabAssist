import type {LoadCurrentProfile,SourceCurrentCapacity} from './current-bounds';
import type { ArchiveData } from "./circuits";
export type WiringLanguage = "ar" | "en" | "mixed";
export type PinRoles = Record<string, Record<string, "input" | "output">>;
export type WiringEvidence = {
  id: string;
  title: string;
  url: string;
  section: string;
  scope: string;
  text: string;
};
export type WiringCorrection = {
  id: string;
  kind: "move-endpoint";
  wireId: string;
  end: "from" | "to";
  partId: string;
  pin: number;
  pinName: string;
  verifiedAgainstRule: string;
  label: string;
};
export type WiringFinding = {
  id: string;
  code: string;
  severity: "error" | "warning" | "information";
  partIds: string[];
  wireIds: string[];
  pins: string[];
  evidenceIds: string[];
  title: string;
  reason: string;
  effect: string;
  action: string;
  corrections: WiringCorrection[];
  actual?: string;
  expected?: string;
  rootCause?: string;
  relatedConsequences?: { code: string; title: string; reason: string; severity: "error" | "warning" | "information" }[];
};
export type WiringReview = {
  engineVersion: string;
  runtime?: {version:string;baseVersion:string;databaseVerified:boolean;releases:{version:string;checksum:string;classification:string;file:string}[];policy:string};
  knowledge?: { version: string; verifiedFactIds: string[]; matchedCaseIds: string[] };
  graphHash: string;
  status: "issues_found" | "needs_information" | "no_detected_issue";
  findings: WiringFinding[];
  evidence: WiringEvidence[];
  coverage: { parts: number; wires: number; unverifiedModels: string[] };
  ai: {
    status:
      | "not_requested"
      | "cached"
      | "completed"
      | "pending"
      | "unavailable"
      | "rejected"
      | "consent_required";
    focusIds: string[];
  };
  scopeNote: string;
  question?: string;
};
export type WiringReviewInput = {
  analysisConditions?: ElectricalAnalysisConditions;
  data: ArchiveData;
  language: WiringLanguage;
  question?: string;
  allowAi?: boolean;
  provider?: "groq" | "gemini";
  pinRoles?: PinRoles;
};

export type WiringConfiguration = { provider: "groq" | "gemini" | null; available: boolean };

/** Optional declared operating inputs; these do not attest a manufacturer's physical ratings. */
export type ElectricalAnalysisConditions = {
  firmwareLibraries?: Record<string,string[]>;
  virtualProfiles?:boolean;
  boardPowerModes?:Record<string,"usb"|"external"|"off"|"unknown">;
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
