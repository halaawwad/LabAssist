import type { WiringEvidence } from "../../../../shared/contracts/circuit-advisory";
import { DEFAULT_KNOWLEDGE, type WiringKnowledge } from "./knowledge-store";
export const KNOWLEDGE_VERSION = DEFAULT_KNOWLEDGE.version;
export const EVIDENCE: WiringEvidence[] = DEFAULT_KNOWLEDGE.evidence;
const tokens = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);
/** Scoped sparse retrieval: exact model/rule evidence first, lexical relevance within that scope. */
export function retrieveEvidence(
  models: string[],
  ids: string[],
  question: string,
  corpus: WiringEvidence[] = EVIDENCE,
) {
  const q = tokens(question),
    wanted = new Set(ids);
  return corpus
    .filter(
      (e) =>
        wanted.has(e.id) ||
        e.scope === "structural" ||
        models.includes(e.scope) ||
        (e.scope === "led" && models.some((m) => m.startsWith("led-"))),
    )
    .map((e) => ({
      e,
      score:
        (wanted.has(e.id) ? 100 : 0) +
        [...tokens(e.text + " " + e.title)].filter((t) => q.has(t)).length,
    }))
    .sort((a, b) => b.score - a.score || a.e.id.localeCompare(b.e.id))
    .filter((x, index) => wanted.has(x.e.id) || index < 12)
    .map((x) => x.e);
}

/** Retrieve examples only when every model they require exists in the submitted graph.
 * Examples explain reviewed patterns; they never override the net engine verdict. */
export function retrieveCases(
  k: WiringKnowledge,
  models: string[],
  question: string,
  codes: string[],
) {
  const q = tokens(question),
    used = new Set(models),
    found = new Set(codes);
  return k.cases
    .filter((c) => c.parts.every((p) => used.has(p.type)))
    .map((c) => ({
      c,
      score:
        c.expected.requiredCodes.filter((code) => found.has(code)).length * 20 +
        [...tokens(c.titleAr + " " + c.explanationAr)].filter((t) => q.has(t)).length,
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.c.id.localeCompare(b.c.id))
    .slice(0, 3)
    .map((x) => x.c);
}

export function retrieveReferences(k: WiringKnowledge, models: string[]) {
  const used = new Set(models);
  return (k.referenceCircuits ?? [])
    .filter(
      (c) =>
        c.verificationStatus === "source_checked_wiring_only" &&
        c.parts.every((p) => used.has(p.type)),
    )
    .slice(0, 3);
}
