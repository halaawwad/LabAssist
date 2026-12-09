import { createHash } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import seed from "./data/wiring-knowledge.v6.json";
import type { WiringEvidence } from "../../../../shared/contracts/circuit-advisory";
import type { Database } from "../database/database.service";
import type { WiringKnowledge } from "./knowledge-types";
export type { WiringKnowledge } from "./knowledge-types";
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export const DEFAULT_KNOWLEDGE = freeze(seed as unknown as WiringKnowledge);
export function knowledgeChecksum(value: unknown): string {
  const ordered = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(ordered)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => a.localeCompare(b, "en"))
              .map(([k, x]) => [k, ordered(x)]),
          )
        : v;
  return createHash("sha256")
    .update(JSON.stringify(ordered(value)))
    .digest("hex");
}
export async function loadKnowledge(db: Database): Promise<WiringKnowledge> {
  const rows = await db.$queryRaw<
    { checksum: string; payload: unknown }[]
  >`SELECT checksum,payload FROM labassist_student.wiring_knowledge_releases WHERE version=${seed.version}`;
  const row = rows[0];
  if (
    !row ||
    row.checksum !== knowledgeChecksum(seed) ||
    knowledgeChecksum(row.payload) !== row.checksum
  )
    throw new ServiceUnavailableException(
      "Local wiring knowledge is missing or unverified. Run knowledge:seed; the circuit is unchanged.",
    );
  return freeze(row.payload as WiringKnowledge);
}
export function evidenceFor(k: WiringKnowledge): WiringEvidence[] {
  return k.evidence;
}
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

/** Library has a separate immutable release so ordinary graph checking does not load its full content. */
export async function assertLibraryRelease(
  db: Database,
  expected: { version: string },
  shipped: unknown,
) {
  const rows = await db.$queryRaw<
    { checksum: string }[]
  >`SELECT checksum FROM labassist_student.wiring_knowledge_releases WHERE version=${expected.version}`;
  if (!rows[0] || rows[0].checksum !== knowledgeChecksum(shipped))
    throw new ServiceUnavailableException("Verified circuit library release is unavailable");
}
