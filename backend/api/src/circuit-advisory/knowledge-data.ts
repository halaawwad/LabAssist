import {withConnectionKnowledge} from './connection-knowledge';
import seed from "./data/wiring-knowledge.v6.json";
import type { WiringKnowledge } from "./knowledge-types";
export type { WiringKnowledge } from "./knowledge-types";
export function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export const DEFAULT_KNOWLEDGE = freeze(withConnectionKnowledge(seed as unknown as WiringKnowledge));
export function fact(k: WiringKnowledge, id: string) {
  const f = k.facts.find((f) => f.id === id);
  if (!f) throw new Error("Missing reviewed electrical fact: " + id);
  return f;
}
export function numberFact(k: WiringKnowledge, id: string, field: "min" | "max" | "value") {
  const f = fact(k, id) as unknown as Record<string, unknown>;
  const v = f[field];
  if (typeof v !== "number" || !Number.isFinite(v))
    throw new Error("Missing reviewed electrical value: " + id);
  return v;
}
