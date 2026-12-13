import { BadRequestException, ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { Role, type Actor } from "../common/security/identity";
import type { Database } from "../database/database.service";
import supplement from "./data/wiring-component-knowledge.v7.json";
import { knowledgeChecksum } from "./knowledge-store";
const SHIPPED_CHECKSUM = knowledgeChecksum(supplement);
/** Read-only coverage; documented topology does not attest complete compatibility. */
export async function componentKnowledge(db: Database, actor: Actor, model?: string, pinOffset = 0) {
  if (actor.role !== Role.STUDENT) throw new ForbiddenException("Student circuit workspace required");
  if (!Number.isInteger(pinOffset) || pinOffset < 0 || pinOffset > 2000) throw new BadRequestException("Invalid pin offset");
  if (model !== undefined && !supplement.components.some((c) => c.id === model)) throw new BadRequestException("Unknown catalog component");
  const rows = await db.$queryRaw<{ checksum: string; payload: unknown }[]>`
    SELECT checksum,payload FROM labassist_student.wiring_knowledge_releases WHERE version=${supplement.version}`;
  const row = rows[0];
  if (!row || row.checksum !== SHIPPED_CHECKSUM || knowledgeChecksum(row.payload) !== row.checksum)
    throw new ServiceUnavailableException("Component knowledge supplement is missing or unverified");
  if (!model) return { version: supplement.version, parent: supplement.parent, activeEngineReplacement: false,
    components: supplement.components.map((c) => ({ model: c.id, name: c.catalogName, functionalCoverage: c.functionalCoverage,
      procedures: c.procedureIds.length, missingInformation: c.missingInformation, safetyScope: c.safetyScope })), policy: supplement.policy };
  const pins = supplement.pinProfiles.filter((p) => p.model === model);
  return { version: supplement.version, component: supplement.components.find((c) => c.id === model),
    procedures: supplement.procedures.filter((p) => p.applicableModels.includes(model)),
    compatibility: supplement.compatibilityMatrix.filter((p) => p.component === model), pins: pins.slice(pinOffset, pinOffset + 60),
    totalPins: pins.length, nextPinOffset: pinOffset + 60 < pins.length ? pinOffset + 60 : null, policy: supplement.policy };
}
