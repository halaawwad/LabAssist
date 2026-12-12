export type ReviewFact = {
  criterionId: string;
  status: "partial" | "missing" | "needs_manual_check";
  suggestion: string;
};
type Finding = { criterionId: string; status: string; evidence: string; suggestion: string };
/** Observable editor facts take precedence over an advisory interpretation of extracts. */
export function reconcileReview<T extends Finding>(
  findings: T[],
  facts: ReviewFact[] = [],
  source: "editor" | "uploaded_pdf" = "editor",
): T[] {
  return findings.map((f) => {
    const fact =
      source === "uploaded_pdf" ? undefined : facts.find((x) => x.criterionId === f.criterionId);
    if (fact) return { ...f, status: fact.status, suggestion: fact.suggestion };
    if (
      f.status === "needs_manual_check" &&
      !f.evidence.trim() &&
      (!f.suggestion.trim() ||
        /\b(?:add|insert|missing)\b|أضف|أضيف|اضف|أدرج|ادرج|يفتقد/i.test(f.suggestion))
    )
      return {
        ...f,
        suggestion:
          "The reviewed extracts do not establish this requirement. Check the relevant report section; this does not prove it is missing. / المقتطفات لا تكفي للحكم على هذا البند؛ راجعيه في التقرير، ولا تضيفي معيارًا أو قياسًا بدون أساس فعلي.",
      };
    return f;
  });
}
export function readableReviewEvidence(id: string, evidence: string): string {
  if (id !== "cover") return evidence;
  const match = evidence.match(/(?:\[Section cover\]\s*)?(\{[\s\S]*\})/);
  if (!match) return evidence;
  try {
    const meta = JSON.parse(match[1]!);
    const fields = [
      ["Project", meta.title],
      ["Department", meta.department],
      ["Specialization", meta.specialization],
      ["Supervisor", meta.supervisor],
      ["Date", meta.date],
    ];
    const lines = fields.map(
      ([label, value]) =>
        `${label}: ${typeof value === "string" && value.trim() ? value : "Not provided"}`,
    );
    if (Array.isArray(meta.students))
      for (const student of meta.students)
        lines.push(
          `${student.name || "Unnamed student"} · ${student.number || "No student number"}`,
        );
    return lines.join("\n");
  } catch {
    return "Cover extract is incomplete. Check the cover details in the report editor.";
  }
}
