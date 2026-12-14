import { validate as validateGeneratedCircuit } from "./generated-validate";
import { validateCircuit } from "../../../../../shared/circuits/validate";
import { CATALOG_MAP, placedDefinition } from "./catalog";
import type { CircuitData } from "./types";
export type {
  IssueType,
  Issue,
  ValidationResult as SharedValidationResult,
} from "../../../../../shared/circuits/validate";
export type ValidationResult =
  import("../../../../../shared/circuits/validate").ValidationResult & { unconfirmedWires: number };
export const validate = (data: CircuitData) =>
  data.parts.some((p) => p.type.startsWith("generated-"))
    ? validateGeneratedCircuit(data)
    : { ...validateCircuit(data, CATALOG_MAP, placedDefinition), unconfirmedWires: 0 };
