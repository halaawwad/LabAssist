import { useProjectReportReviews } from "../../../../../shared/reports/useProjectReportReviews";
import {
  normalizeFinalDocument,
  normalizePresentation,
} from "../../../../../shared/reports/report-content";
import { starterDeck, newSlide, validDeck } from "../../../../student/src/lib/presentations";
import { webClient } from "../../../../../shared/auth/web-session";
import {
  type ReportWorkspace,
  type ReportWindow,
} from "../../../../../shared/reports/useReportWorkspace";
import type { ProjectWorkspace } from "../../../../../shared/contracts/project-work";
import type {
  FinalReportProject,
  FinalReportReview,
  ReportPage,
  ReportSectionId,
  AbetCriterionId,
} from "../../data/supervisor/finalReportsMockData";
import image from "../../assets/supervisor-project-robot.png";
type Row = {
  project: ProjectWorkspace;
  final: ReportWorkspace<any> | null;
  presentation: ReportWorkspace<any> | null;
  windows: Record<"FINAL" | "PRESENTATION", ReportWindow>;
  opened?: any;
  deck?: any;
};
const newest = (doc: ReportWorkspace<any> | null) =>
  doc?.submissions.find((s) => s.state === "SUBMITTED") ?? doc?.submissions[0];
const printable = new Set([
  "dedication",
  "acknowledgment",
  "disclaimer",
  "contents",
  "figures",
  "tables",
  "abbreviations",
  "abstract",
  "introduction",
  "background",
  "methodology",
  "results",
  "discussion",
  "conclusions",
  "references",
]);
export function reviewProject(row: Row): FinalReportProject {
  const p = row.project,
    content = row.opened?.content
      ? normalizeFinalDocument<any>(row.opened.content, {
          meta: {
            title: p.name,
            students: p.students.map((s) => ({ name: s.name, number: s.universityNumber ?? "" })),
            supervisor: p.supervisors.map((s) => s.name).join(" / "),
            date: "",
            department: "",
            specialization: "",
          },
          sections: [],
        })
      : undefined,
    sections = Array.isArray(content?.sections) ? content.sections : [];
  const pages: ReportPage[] = [{ id: "cover", section: "cover", number: "", blocks: [] }];
  for (const [i, s] of sections.entries()) {
    const section = (printable.has(s.id) ? s.id : "introduction") as ReportSectionId;
    pages.push({
      id: s.id,
      section,
      number: String(i + 1),
      title: s.title ?? s.id,
      blocks: (s.blocks ?? []).map((b: any, index: number) => {
        const id = b.id ?? `${s.id}-${index}`;
        if (b.kind === "image")
          return { id, kind: "figure", image: b.url ?? "", caption: b.text ?? "" };
        if (b.kind === "table")
          return {
            id,
            kind: "table",
            caption: b.text ?? "",
            head: b.rows?.[0] ?? [],
            rows: b.rows?.slice(1) ?? [],
          };
        return { id, kind: b.kind === "heading" ? "heading" : "paragraph", text: b.text ?? "" };
      }),
    });
  }
  const actualDeck = row.deck
    ? normalizePresentation(row.deck, starterDeck(p.name), newSlide)
    : undefined;
  const slides = (actualDeck?.slides ?? []).map((s: any) => ({
    id: s.id,
    layout: "bullets" as const,
    title: s.title ?? "",
    subtitle: s.kicker ?? "",
    items: [
      s.body ?? "",
      ...(s.objects ?? []).filter((o: any) => o.kind === "text").map((o: any) => o.text ?? ""),
    ].filter(Boolean),
  }));
  return {
    id: p.id,
    canonicalId: p.id,
    originalPresentationAvailable: p.originalDocuments?.some((d) => d.kind === "PRESENTATION") ?? false,
    originalReportAvailable: p.originalDocuments?.some((d) => d.kind === "FINAL") ?? false,
    name: p.name,
    code: p.projectNumber ?? "",
    image,
    supervisorIds: p.supervisors.map((s) => s.id),
    students: p.students.map((s) => ({ name: s.name, id: s.universityNumber ?? "" })),
    year: p.term.name,
    pages,
    slides,
    presentationFile: {
      fileName: p.name + ".pdf",
      submittedAt: newest(row.presentation)?.submittedAt ?? "",
      fileSizeMb: 0,
      pageCount: slides.length,
    },
    criterionPages: {} as Record<AbetCriterionId, string>,
    deck: actualDeck && validDeck(actualDeck) ? actualDeck : undefined,
    finalDocument: content,
  };
}
export function reviewState(row: Row): FinalReportReview {
  const comments = row.opened?.feedback ?? [],
    decision = [...comments].reverse().find((f: any) => f.decision)?.decision;
  const submissions = (row.final?.submissions ?? [])
    .slice()
    .reverse()
    .map((s, index) => ({
      version: "v" + (s.versionNumber ?? index + 1),
      fileName: row.project.name + ".pdf",
      submittedAt: s.submittedAt,
      // Native sections are not PDF pages, and no generated file size was measured here.
      fileSizeMb: null,
      pageCount: null,
      status: (s.state === "SUBMITTED"
        ? (s.reviewDecision ?? (s.id === newest(row.final)?.id ? decision : undefined)) ===
          "APPROVED"
          ? "approved"
          : (s.reviewDecision ?? (s.id === newest(row.final)?.id ? decision : undefined)) ===
              "NEEDS_CHANGES"
            ? "revision"
            : "submitted"
        : "submitted") as "approved" | "revision" | "submitted",
      reviewedAt: s.reviewedAt?.slice(0, 10) ?? null,
    }));
  if (!submissions.length)
    submissions.push({
      version: "—",
      fileName: "",
      submittedAt: null as any,
      fileSizeMb: null,
      pageCount: null,
      status: "draft" as any,
      reviewedAt: null,
    });
  return {
    id: row.project.id,
    submissions,
    missing: [
      "problem",
      "objectives",
      "requirements",
      "constraints",
      "architecture",
      "implementation",
      "verification",
      "results",
      "discussion",
      "conclusions",
      "references",
    ],
    criteria: row.opened?.checklist?.criteria ?? {},
    feedback: comments.map((f: any) => ({
      id: f.id,
      supervisorId: f.createdBy,
      text: f.body,
      date: f.createdAt.slice(0, 10),
      version: "v" + (newest(row.final)?.versionNumber ?? 1),
      kind:
        f.decision === "APPROVED"
          ? "approval"
          : f.decision === "NEEDS_CHANGES"
            ? "revision"
            : "comment",
    })),
  };
}
export function useFinalReportReviews(
  accountId: string | undefined,
  selected: string | null,
  term = "current",
) {
  return useProjectReportReviews(
    webClient(import.meta.env),
    accountId,
    selected,
    reviewProject,
    reviewState,
    term,
  );
}
