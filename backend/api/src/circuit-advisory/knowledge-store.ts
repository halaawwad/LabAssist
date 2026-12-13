import {withApprovedLearnedKnowledge} from './rag/learned-store';
import {withConnectionKnowledge} from './connection-knowledge';
import {RUNTIME_RELEASE} from "./runtime-release";
import { createHash } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import seed from "./data/wiring-knowledge.v6.json";
import type { WiringEvidence } from "../../../../shared/contracts/circuit-advisory";
import type { Database } from "../database/database.service";
import type { WiringKnowledge } from "./knowledge-types";
import { freeze } from "./knowledge-data";
export { DEFAULT_KNOWLEDGE, fact, numberFact } from "./knowledge-data";
export type { WiringKnowledge } from "./knowledge-types";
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
  if(process.env['WIRING_RUNTIME_STRICT']==='1'){
    for(const release of [...RUNTIME_RELEASE.releases,{version:RUNTIME_RELEASE.version,checksum:knowledgeChecksum(RUNTIME_RELEASE)}]){
      const found=await db.$queryRaw<{checksum:string;payload:unknown}[]>`SELECT checksum,payload FROM labassist_student.wiring_knowledge_releases WHERE version=${release.version}`;
      if(!found[0]||found[0].checksum!==release.checksum||knowledgeChecksum(found[0].payload)!==release.checksum)throw new ServiceUnavailableException('Cumulative wiring runtime release is missing or inconsistent; circuit unchanged.');
    }
  }
  return freeze(await withApprovedLearnedKnowledge(db,withConnectionKnowledge(row.payload as WiringKnowledge)));
}
export function evidenceFor(k: WiringKnowledge): WiringEvidence[] {
  return k.evidence;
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
