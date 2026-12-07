import { chunkReport } from "./report-evidence";
import { createHash } from "node:crypto";
export type ProjectBrief = { name: string; subtitle: string; abstract: string };
export const PROJECT_MATCH_VERSION = "project-match-v2";
const clean = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();
export function projectBriefHash(brief: ProjectBrief) {
  return createHash("sha256").update(JSON.stringify(brief)).digest("hex");
}
/** Only the server-owned project description is a comparison baseline. Uploaded cover fields are not. */
export function checkedProjectMatch(raw: any, brief: ProjectBrief, report: string) {
  const projectText = [brief.name, brief.subtitle, brief.abstract].join("\n");
  const quote = (value: unknown, source: string) =>
    typeof value === "string" &&
    value.trim().length >= 20 &&
    value.trim().length <= 600 &&
    clean(source).includes(clean(value))
      ? value.trim()
      : "";
  const projectEvidence = quote(raw?.projectEvidence, projectText);
  const reportEvidence = quote(raw?.reportEvidence, report);
  const hasBrief = [brief.subtitle, brief.abstract].join(" ").trim().length >= 40;
  const supported = hasBrief && !!projectEvidence && !!reportEvidence;
  const status =
    supported && ["aligned", "mismatch"].includes(raw?.status)
      ? (raw.status as "aligned" | "mismatch")
      : "uncertain";
  return {
    version: PROJECT_MATCH_VERSION,
    status,
    projectName: brief.name,
    projectEvidence,
    reportEvidence,
    explanation:
      status === "uncertain"
        ? "لم يُحسم تطابق فكرة الملف مع المشروع؛ يلزم وصف مشروع كافٍ ودليل واضح من الطرفين. لا يعني ذلك أن التقرير خاطئ."
        : typeof raw?.explanation === "string"
          ? raw.explanation.trim().slice(0, 900)
          : "",
    reviewScope: status === "aligned" ? "project" : "document_only",
    message:
      status === "mismatch"
        ? "التقرير يبدو متعلقًا بفكرة مشروع مختلفة. نتائج متطلبات الجامعة أدناه تخص الملف فقط، ولا تُعد تقييمًا لمشروعك. راجعي الملف أو المشروع المختار."
        : status === "aligned"
          ? "توجد أدلة على توافق الفكرة الأساسية؛ هذا لا يثبت صحة التنفيذ أو النتائج."
          : "فحص متطلبات الجامعة يخص الملف فقط حتى تأكيد انتمائه للمشروع.",
  };
}

/** Contradictions are advisory and must show two distinct, traceable report quotations. */
export function checkedConsistency(raw: unknown, report: string) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 3)
    .filter(
      (item: any) =>
        typeof item?.firstEvidence === "string" &&
        typeof item?.secondEvidence === "string" &&
        item.firstEvidence.trim().length >= 20 &&
        item.secondEvidence.trim().length >= 20 &&
        item.firstEvidence.length <= 600 &&
        item.secondEvidence.length <= 600 &&
        clean(item.firstEvidence) !== clean(item.secondEvidence) &&
        clean(report).includes(clean(item.firstEvidence)) &&
        clean(report).includes(clean(item.secondEvidence)) &&
        typeof item.explanation === "string" &&
        !!item.explanation.trim() &&
        typeof item.suggestion === "string" &&
        !!item.suggestion.trim(),
    )
    .map((item: any) => ({
      firstEvidence: item.firstEvidence.trim(),
      secondEvidence: item.secondEvidence.trim(),
      explanation: item.explanation.trim().slice(0, 900),
      suggestion: item.suggestion.trim().slice(0, 700),
    }));
}

export type MatchPassage = { id: string; text: string; page?: number };
/** Purpose passages are selected independently of hardware names and the university rubric. */
export function projectMatchPassages(report: string): MatchPassage[] {
  return chunkReport(report, 520, 80)
    .filter((c) => !c.indexPage && c.section !== "references")
    .map((c) => ({
      c,
      score:
        (c.section === "abstract"
          ? 50
          : c.section === "introduction"
            ? 25
            : c.page === 1
              ? 20
              : 0) +
        (/purpose|objective|aims?|designed to|system.{0,30}(?:converts?|detects?|provides?)|هدف|يهدف|فكرة|المشروع/iu.test(
          c.text,
        )
          ? 15
          : 0),
    }))
    .sort((a, b) => b.score - a.score || a.c.offset - b.c.offset)
    .slice(0, 8)
    .sort((a, b) => a.c.offset - b.c.offset)
    .map(({ c }, i) => ({ id: `match-${i + 1}`, text: c.text.trim(), page: c.page }));
}
export function renderMatchPassages(passages: MatchPassage[]) {
  return passages
    .map((p) => `[Match ${p.id}] ${p.page ? `[Page ${p.page}] ` : ""}${p.text}`)
    .join("\n");
}
export function resolveProjectMatch(
  raw: any,
  brief: ProjectBrief,
  passages: MatchPassage[],
  report: string,
) {
  const selected = passages.find((p) => p.id === raw?.reportEvidenceId);
  const baseline = (brief.abstract.trim() || brief.subtitle.trim()).slice(0, 550);
  const result = checkedProjectMatch(
    { ...raw, projectEvidence: baseline, reportEvidence: selected?.text },
    brief,
    report,
  );
  return {
    ...result,
    explanation:
      result.status === "aligned"
        ? "وظيفة النظام في المقطع المختار تتوافق مع فكرة المشروع المحفوظة. المقارنة تعتمد على الغرض والوظيفة، ولا يكفي تشابه الاسم أو القطع وحده."
        : result.status === "mismatch"
          ? "وظيفة النظام في المقطع المختار تختلف عن فكرة المشروع المحفوظة. قارني وصف المشروع بالمقطع الأصلي أدناه؛ اختلاف الحكم متعلق بالفكرة والوظيفة."
          : result.explanation,
    reportPage: result.reportEvidence ? selected?.page : undefined,
    evidenceMethod: "server-resolved-passage",
  };
}
