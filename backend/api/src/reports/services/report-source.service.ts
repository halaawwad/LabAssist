import {
  buildReviewPassages,
  renderReviewPassages,
  groundFindings,
  manualAdvice,
  observedAdvice,
  hasSubstantiveEvidence,
  localObservations,
  verifiedIssue as verifiedGroundedIssue,
  type ReviewPassage,
} from "./grounded-review";
import {
  checkedConsistency,
  projectMatchPassages,
  renderMatchPassages,
  resolveProjectMatch,
  projectBriefHash,
  ProjectBrief,
  PROJECT_MATCH_VERSION,
} from "./project-report-match";
import { REPORT_REVIEW_INSTRUCTIONS, reportResponseFormat } from "./report-review-prompt";
import {
  EVIDENCE_PIPELINE,
  retrieveEvidence,
  structuralChecks,
  checkLayout,
  evidenceMatchesCriterion,
} from "./report-evidence";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Database } from "../../database/database.service";
import { Actor, Role } from "../../common/security/identity";
import { WeeklyReportsRepository } from "../repositories/weekly-reports.repository";
import { FINAL_RUBRIC, FINAL_RUBRIC_ENGINE, PRESENTATION_RUBRIC } from "../rubrics/university-2025";
const normalizeQuote = (value: string) =>
  value
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e]/g, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
export function reviewEvidence(text: string) {
  return retrieveEvidence(text).text;
}
export function checkedReview(
  raw: any,
  evidence: string,
  rubric: readonly (readonly [string, string])[] = FINAL_RUBRIC,
) {
  if (!raw || typeof raw.summary !== "string" || !Array.isArray(raw.findings))
    throw new BadGatewayException("AI returned an invalid review.");
  const sourcePages = evidence.split(/(?=\[(?:(?:Page|Slide) \d+|Section [^\]]+)\])/);
  const findings = rubric.map(([id, requirement]) => {
    const f = raw.findings.find((x: any) => x?.criterionId === id);
    const candidate =
      typeof f?.status === "string" ? f.status.toLowerCase().trim() : "needs_manual_check";
    const quote = typeof f?.evidence === "string" ? f.evidence.trim().slice(0, 300) : "";
    const matches = quote
      ? sourcePages.filter((p) => normalizeQuote(p).includes(normalizeQuote(quote)))
      : [];
    const supported =
      matches.length > 0 &&
      matches.some((p) => evidenceMatchesCriterion(id, quote, p, candidate !== "partial"));
    const statuses = ["present", "partial", "missing", "not_applicable", "needs_manual_check"];
    let status = statuses.includes(candidate) ? candidate : "needs_manual_check";
    // An extract cannot prove absence; positive findings require a verifiable quotation.
    if (
      status === "missing" ||
      ((status === "present" || status === "partial" || status === "not_applicable") &&
        !supported) ||
      (quote && !supported)
    )
      status = "needs_manual_check";
    const issueQuote = typeof f?.issueEvidence === "string" ? f.issueEvidence.trim() : "";
    const issueSupported =
      !!issueQuote && matches.some((p) => normalizeQuote(p).includes(normalizeQuote(issueQuote)));
    const explicitIncomplete =
      /^(?:no (?:measurements?|results?|procedure|experiments?).{0,45}(?:recorded|provided|described|performed)|this (?:chapter|section) (?:will be|is to be) completed|لم (?:يتم|تُجر|تجر|نسجل).{0,35}(?:قياس|تجرب|نتائج))/i.test(
        issueQuote,
      );
    const abstractReference =
      id === "abstract" &&
      /\[\d+(?:[,–-]\d+)*\]|(?:figure|table|chapter|section)\s+\d+/i.test(issueQuote);
    const verifiedIssue =
      issueSupported &&
      ((f?.issueType === "explicit_incomplete" && explicitIncomplete) ||
        (f?.issueType === "abstract_cross_reference" && abstractReference) ||
        verifiedGroundedIssue(f?.issueType, issueQuote, matches.join("\n"), id));
    if (status === "partial" && !verifiedIssue) status = "needs_manual_check";
    const suggestion = typeof f?.suggestion === "string" ? f.suggestion.trim().slice(0, 700) : "";
    return {
      criterionId: id,
      requirement,
      status,
      evidence: supported ? quote : "",
      pages: supported
        ? [
            ...new Set(
              matches.map((p) => Number(p.match(/\[(?:Page|Slide) (\d+)\]/)?.[1])).filter(Boolean),
            ),
          ]
        : [],
      sections: supported
        ? [...new Set(matches.map((p) => p.match(/\[Section ([^\]]+)\]/)?.[1]).filter(Boolean))]
        : [],
      issueEvidence: verifiedIssue ? issueQuote : "",
      suggestion:
        status === "needs_manual_check"
          ? "الدليل المتاح لا يثبت وجود نقص في التقرير. تحققي من هذا المتطلب في القسم الكامل والتنسيق الأصلي؛ لا تضيفي محتوى لمجرد أنه لم يظهر في المقتطف."
          : !suggestion || /^(لا توجد|none|n\/a)[.\s]*$/i.test(suggestion)
            ? status === "present"
              ? "لا يوجد تعديل مقترح على الدليل الذي تم التحقق منه."
              : "راجعي هذا المتطلب في الملف الأصلي؛ المقتطفات لا تكفي للحكم الكامل."
            : suggestion,
    };
  });
  const present = findings.filter((f) => f.status === "present").length,
    partial = findings.filter((f) => f.status === "partial").length,
    manual = findings.filter((f) => f.status === "needs_manual_check").length;
  return {
    summary: `عُثر على أدلة مرتبطة بـ${present} بنود، و${partial} ملاحظات لها دليل محدد، و${manual} بنود لم يُحسم تحققها. هذه مراجعة أدلة وليست علامة أو حكمًا على جودة التقرير.`,
    assessmentMode: "evidence-review",
    assessmentBasis: {
      method: "criterion-scoped-source-extracts",
      criteria: rubric.map(([id, requirement]) => ({ id, requirement })),
      meaning: "Evidence presence and supported observations, not requirement certification.",
      notEstablished: ["academic-grade", "abet-student-outcomes", "experimental-validity", "full-visual-compliance"],
    },
    findings,
    advisory: true,
    reviewSchema: 2,
    coverage:
      "Source extracts reviewed; full layout, pagination and uncertain omissions still require manual verification.",
    rubric: FINAL_RUBRIC_ENGINE,
  };
}
export function checkedGroundedReview(
  raw: any,
  source: string,
  passages: ReviewPassage[],
  rubric: readonly (readonly [string, string])[] = FINAL_RUBRIC,
) {
  const result = checkedReview(
    groundFindings(raw, passages),
    renderReviewPassages(passages),
    rubric,
  );
  const observations = localObservations(source, passages);
  const findings = result.findings.map((f) => {
    const observation = observations.find((o) => o.criterionId === f.criterionId);
    if (observation)
      return {
        ...f,
        status: "partial",
        evidence: observation.evidence,
        issueEvidence: observation.evidence,
        pages: observation.pages,
        suggestion: observation.suggestion,
      };
    const p = passages.find((p) => p.criterionId === f.criterionId && hasSubstantiveEvidence(p));
    if (f.status === "partial")
      return {
        ...f,
        suggestion: /[\u0621-\u064a]/.test(f.suggestion)
          ? f.suggestion
          : (manualAdvice[f.criterionId] ??
            "الملاحظة تخص الاقتباس المبيّن؛ راجعيه في سياقه الكامل."),
      };
    if (p)
      return {
        ...f,
        status: "present",
        evidence: p.text.slice(0, 600),
        pages: p.page ? [p.page] : [],
        sections: p.section ? [p.section] : [],
        suggestion:
          observedAdvice[f.criterionId] ??
          "يوجد محتوى مرتبط بهذا البند؛ لا يثبت ذلك اكتمال كل تفاصيل المتطلب.",
      };
    const available = passages.find((p) => p.criterionId === f.criterionId);
    return {
      ...f,
      status: "needs_manual_check",
      evidence: available?.text.slice(0, 600) ?? "",
      pages: available?.page ? [available.page] : [],
      suggestion:
        manualAdvice[f.criterionId] ??
        "المقتطف المتاح لا يكفي لإثبات محتوى هذا البند؛ راجعي القسم الكامل.",
    };
  });
  const counts = {
    present: findings.filter((f) => f.status === "present").length,
    partial: findings.filter((f) => f.status === "partial").length,
    manual: findings.filter((f) => f.status === "needs_manual_check").length,
  };
  return {
    ...result,
    findings,
    summary: `تم رصد محتوى مرتبط بـ${counts.present} بنود، و${counts.partial} ملاحظات محددة، و${counts.manual} بنود لم يُحسم محتواها. رصد المحتوى لا يعني استيفاء كل تفاصيل المتطلب، وهذه ليست علامة أو اعتمادًا نهائيًا.`,
    coverage:
      "المراجعة تستند إلى مقاطع محددة من الأقسام المرتبطة بكل متطلب؛ مطابقة التخطيط والصفحات تحتاج معاينة الأصل.",
  };
}
@Injectable()
export class ReportSourceService {
  constructor(
    private db: Database,
    private access: WeeklyReportsRepository,
  ) {}
  private async scope(actor: Actor, project: string) {
    if (![Role.STUDENT, Role.SUPERVISOR].includes(actor.role as Role))
      throw new ForbiddenException("A project member session is required.");
    const scope = await this.access.scope(actor, project);
    if (!scope) throw new NotFoundException("Project report not found.");
    return scope;
  }
  async original(actor: Actor, project: string, kind: string) {
    await this.scope(actor, project);
    if (!["FINAL", "PRESENTATION"].includes(kind))
      throw new NotFoundException("Source document not found.");
    const imported = await this.imported(actor, project, kind);
    const [reference] = await this.db.$queryRawUnsafe<{ source_id: string | null }[]>(
      `SELECT CASE WHEN $3='STUDENT' THEN d.draft_content->>'importedSourceId' ELSE (SELECT v.content->>'importedSourceId' FROM labassist_student.report_submissions s JOIN labassist_student.report_versions v ON v.id=s.version_id WHERE s.document_id=d.id AND s.state='SUBMITTED' ORDER BY s.submitted_at DESC LIMIT 1) END AS source_id FROM labassist_student.report_documents d WHERE d.project_id=$1::uuid AND d.kind=$2`,
      project, kind, actor.role,
    );
    if (reference?.source_id && !imported) throw new NotFoundException("The registered original document is missing.");
    const [historical] = await this.db.$queryRawUnsafe<any[]>(
      "SELECT original_name,mime_type,sha256,content,page_count,source_url FROM labassist_student.project_source_documents WHERE project_id=$1::uuid AND kind=$2",
      project,
      kind,
    );
    const f = imported ?? historical;
    if (!f) return { available: false as const };
    if (!f.content || f.content.length === 0) throw new NotFoundException("The registered original document is missing.");
    return {
      name: f.original_name,
      mime: f.mime_type,
      sha256: f.sha256,
      pages: f.page_count,
      sourceUrl: f.source_url,
      base64: Buffer.from(f.content).toString("base64"),
    };
  }
  private async imported(actor: Actor, project: string, kind: string) {
    const [f] = await this.db.$queryRawUnsafe<any[]>(
      `SELECT i.*,i.sections FROM labassist_student.report_imports i JOIN labassist_student.report_documents d ON d.project_id=i.project_id AND d.kind=i.kind WHERE i.project_id=$1::uuid AND i.kind=$2 AND i.id::text=CASE WHEN $3='STUDENT' THEN d.draft_content->>'importedSourceId' ELSE (SELECT v.content->>'importedSourceId' FROM labassist_student.report_submissions s JOIN labassist_student.report_versions v ON v.id=s.version_id WHERE s.document_id=d.id AND s.state='SUBMITTED' ORDER BY s.submitted_at DESC LIMIT 1) END`,
      project,
      kind,
      actor.role,
    );
    return f;
  }
  async sections(actor: Actor, project: string, kind: string) {
    await this.scope(actor, project);
    const f = await this.imported(actor, project, kind);
    return { sections: f?.sections ?? [], name: f?.original_name ?? null };
  }
  private async version(project: string, actor?: Actor, kind = "FINAL") {
    const [v] = await this.db.$queryRawUnsafe<{ id: string }[]>(
      "SELECT v.id FROM labassist_student.report_documents d JOIN labassist_student.report_submissions s ON s.document_id=d.id AND s.state='SUBMITTED' JOIN labassist_student.report_versions v ON v.id=s.version_id WHERE d.project_id=$1::uuid AND d.kind=$2 ORDER BY s.submitted_at DESC LIMIT 1",
      project,
      kind,
    );
    if (actor?.role === Role.STUDENT) {
      const [draft] = await this.db.$queryRawUnsafe<{ id: string }[]>(
        `SELECT v.id FROM labassist_student.report_documents d JOIN labassist_student.report_versions v ON v.document_id=d.id AND v.document_revision=d.revision WHERE d.project_id=$1::uuid AND d.kind=$2 ORDER BY v.version_number DESC LIMIT 1`,
        project,
        kind,
      );
      if (draft) return draft.id;
    }
    if (!v) throw new ConflictException("A submitted final report is required.");
    return v.id;
  }
  async review(actor: Actor, project: string, kind = "FINAL") {
    await this.scope(actor, project);
    if (!["FINAL", "PRESENTATION"].includes(kind))
      throw new NotFoundException("Unknown report kind.");
    const version = await this.version(project, actor, kind);
    let [run] = await this.db.$queryRawUnsafe<any[]>(
      'SELECT id,status,result,error_text AS error,created_at AS "createdAt",version_id AS "versionId" FROM labassist_student.report_check_runs WHERE version_id=$1::uuid AND engine=$2 ORDER BY created_at DESC,id DESC LIMIT 1',
      version,
      kind === "PRESENTATION" ? "presentation-advisory-v1" : FINAL_RUBRIC_ENGINE,
    );
    if (run?.result?.projectMatch) {
      const brief = await this.projectBrief(project);
      if (
        run.result.projectMatch.status === "uncertain" &&
        run.result.projectBriefHash === projectBriefHash(brief)
      ) {
        const prior = await this.priorProjectMatch(
          project,
          kind,
          run.result.sourceSha256,
          run.result.projectBriefHash,
        );
        if (prior) run = { ...run, result: { ...run.result, projectMatch: prior } };
      }
      return {
        ...run,
        result: {
          ...run.result,
          projectContextChanged: run.result.projectBriefHash !== projectBriefHash(brief),
        },
      };
    }
    return run ?? {};
  }
  private async documentSource(
    actor: Actor,
    project: string,
    kind: string,
    scope: { reviewable?: boolean },
  ) {
    const imported = await this.imported(actor, project, kind);
    const [historical] = await this.db.$queryRawUnsafe<
      { text_content: string; sha256: string; content?: Buffer }[]
    >(
      "SELECT text_content,sha256,content FROM labassist_student.project_source_documents WHERE project_id=$1::uuid AND kind=$2",
      project,
      kind,
    );
    const [native] = !imported
      ? await this.db.$queryRawUnsafe<any[]>(
          actor.role === Role.STUDENT
            ? "SELECT draft_content AS content FROM labassist_student.report_documents WHERE project_id=$1::uuid AND kind=$2 AND deleted_at IS NULL"
            : "SELECT v.content FROM labassist_student.report_documents d JOIN labassist_student.report_submissions s ON s.document_id=d.id AND s.state='SUBMITTED' JOIN labassist_student.report_versions v ON v.id=s.version_id WHERE d.project_id=$1::uuid AND d.kind=$2 ORDER BY s.submitted_at DESC LIMIT 1",
          project,
          kind,
        )
      : [];
    const nativeContent = native?.content;
    // A converted editor is not a faithful substitute for the uploaded PDF.
    // Resolve the original by its recorded hash inside this project, never by a caller-supplied id.
    const convertedHash = nativeContent?.convertedFrom?.sha256;
    if (
      kind === "FINAL" &&
      typeof convertedHash === "string" &&
      /^[a-f0-9]{64}$/i.test(convertedHash)
    ) {
      const [original] = await this.db.$queryRawUnsafe<any[]>(
        "SELECT text_content,sha256,content,original_name,page_count FROM labassist_student.report_imports WHERE project_id=$1::uuid AND kind=$2 AND sha256=$3 ORDER BY created_at DESC LIMIT 1",
        project,
        kind,
        convertedHash,
      );
      if (original) return { ...original, reviewSource: "uploaded_pdf" as const };
    }
    const nativeText =
      kind === "FINAL" &&
      Array.isArray(nativeContent?.sections) &&
      nativeContent.sections.some((s: any) =>
        s.blocks?.some((b: any) => b.text?.trim() || b.rows?.length),
      ) &&
      Array.isArray(nativeContent.sections)
        ? "[Section cover] " +
          JSON.stringify(nativeContent.meta) +
          "\n" +
          nativeContent.sections
            .map(
              (s: any) =>
                "[Section " +
                s.id +
                "] " +
                s.blocks
                  .map((b: any) => (b.kind === "table" ? JSON.stringify(b.rows) : (b.text ?? "")))
                  .join("\n"),
            )
            .join("\n")
        : "";
    // Archived university originals take precedence over demonstration editor content.
    const useNative = !!nativeText && !(scope.reviewable === false && historical);
    const source =
      imported ??
      (useNative
        ? {
            text_content: nativeText,
            sha256: createHash("sha256").update(nativeText).digest("hex"),
          }
        : historical);
    if (!source) throw new NotFoundException("Original report text is not available.");
    return {
      ...source,
      reviewSource: imported || !useNative ? ("uploaded_pdf" as const) : ("editor" as const),
    };
  }
  private async documentChecks(source: { text_content: string; content?: Buffer }, kind: string) {
    const independentChecks = kind === "FINAL" ? structuralChecks(source.text_content) : [];
    if (kind === "FINAL" && source.content) {
      try {
        const parsed = await require(resolve(__dirname, "../../../tools/source-pdf.cjs")).readPdf(
          Buffer.from(source.content),
          { layout: true },
        );
        independentChecks.push(...checkLayout(parsed.layout ?? []));
      } catch {
        independentChecks.push({
          id: "pdf-layout",
          status: "needs_manual_check",
          message: "تعذّر فحص تخطيط الملف؛ لا تُستنتج سلامة التنسيق من النص وحده.",
          pages: [],
        });
      }
    }
    return independentChecks;
  }
  private async priorProjectMatch(
    project: string,
    kind: string,
    sourceHash: string,
    briefHash: string,
  ) {
    if (!/^[a-f0-9]{64}$/i.test(sourceHash ?? "") || !/^[a-f0-9]{64}$/i.test(briefHash ?? ""))
      return null;
    const [row] = await this.db.$queryRawUnsafe<any[]>(
      `SELECT r.result->'projectMatch' AS match FROM labassist_student.report_check_runs r
       JOIN labassist_student.report_versions v ON v.id=r.version_id
       JOIN labassist_student.report_documents d ON d.id=v.document_id
       WHERE d.project_id=$1::uuid AND d.kind=$2 AND r.status='SUCCEEDED'
       AND r.result->>'sourceSha256'=$3 AND r.result->>'projectBriefHash'=$4
       AND r.result->'projectMatch'->>'version'=$5
       AND r.result->'projectMatch'->>'status' IN ('aligned','mismatch')
       ORDER BY r.finished_at DESC,r.id DESC LIMIT 1`,
      project,
      kind,
      sourceHash,
      briefHash,
      PROJECT_MATCH_VERSION,
    );
    return row?.match?.version === PROJECT_MATCH_VERSION &&
      ["aligned", "mismatch"].includes(row.match.status)
      ? row.match
      : null;
  }
  private async projectBrief(project: string): Promise<ProjectBrief> {
    const [row] = await this.db.$queryRawUnsafe<ProjectBrief[]>(
      "SELECT name,subtitle,abstract FROM labassist_student.projects WHERE id=$1::uuid",
      project,
    );
    return { name: row?.name ?? "", subtitle: row?.subtitle ?? "", abstract: row?.abstract ?? "" };
  }
  async analysis(actor: Actor, project: string, kind = "FINAL") {
    const scope = await this.scope(actor, project);
    if (!["FINAL", "PRESENTATION"].includes(kind))
      throw new NotFoundException("Unknown report kind.");
    const source = await this.documentSource(actor, project, kind, scope);
    const retrieval = retrieveEvidence(
      source.text_content,
      kind === "FINAL" ? FINAL_RUBRIC : PRESENTATION_RUBRIC,
    );
    return {
      pipelineVersion: EVIDENCE_PIPELINE,
      sourceSha256: source.sha256,
      reviewSource: source.reviewSource,
      assessmentMode: "evidence-review",
      retrieval: retrieval.manifest,
      independentChecks: await this.documentChecks(source, kind),
      externalProviderUsed: false,
    };
  }
  async run(actor: Actor, project: string, kind = "FINAL") {
    const scope = await this.scope(actor, project);
    if (actor.role !== Role.STUDENT)
      throw new ForbiddenException("Only a project student can request an advisory review.");
    const old = await this.review(actor, project, kind);
    if (old.status === "PENDING" && Date.now() - Date.parse(old.createdAt) < 120000)
      throw new ConflictException("A review is already running.");
    const key = process.env.GROQ_API_KEY;
    if (!key) throw new ServiceUnavailableException("AI review is not configured.");
    const version = await this.version(project, actor, kind);
    const source = await this.documentSource(actor, project, kind, scope);
    const brief = await this.projectBrief(project);
    const briefHash = projectBriefHash(brief);
    if (
      old.status === "SUCCEEDED" &&
      old.result?.reviewSchema === 2 &&
      old.result?.pipelineVersion === EVIDENCE_PIPELINE &&
      old.result?.sourceSha256 === source.sha256 &&
      old.result?.projectMatch?.version === PROJECT_MATCH_VERSION &&
      old.result?.projectBriefHash === briefHash
    )
      return old;
    const rubric = kind === "PRESENTATION" ? PRESENTATION_RUBRIC : FINAL_RUBRIC;
    const matchPassages = projectMatchPassages(source.text_content);
    const matchText = renderMatchPassages(matchPassages);
    const passages = buildReviewPassages(
      source.text_content,
      rubric,
      (kind === "PRESENTATION" ? 12500 : 18000) - matchText.length - 1,
    );
    const evidence = matchText + "\n" + renderReviewPassages(passages);
    const retrieval = {
      manifest: {
        method: "section-filtered-term-ranking",
        totalChunks: passages.length,
        selectedChunks: passages.length,
        selectedCharacters: evidence.length,
        selections: passages.map((p) => ({
          criterionId: p.criterionId,
          evidenceId: p.id,
          page: p.page,
        })),
      },
    };
    const independentChecks = await this.documentChecks(source, kind);
    const model = process.env.GROQ_REPORT_MODEL || "openai/gpt-oss-20b";
    if (evidence.replace(/\[(Page|Slide) \d+\]/g, "").trim().length < 20)
      throw new ConflictException(
        "No selectable text for AI review. Verify image-only documents manually.",
      );
    const [run] = await this.db.$queryRawUnsafe<{ id: string }[]>(
      "INSERT INTO labassist_student.report_check_runs(version_id,requested_by,kind,engine,model) VALUES($1::uuid,$2::uuid,'AI_ASSISTED',$3,$4) RETURNING id",
      version,
      actor.id,
      kind === "PRESENTATION" ? "presentation-advisory-v1" : FINAL_RUBRIC_ENGINE,
      model,
    );
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({
          model,
          temperature: 0,
          max_completion_tokens: 6500,
          reasoning_effort: "low",
          response_format: reportResponseFormat(
            rubric,
            model,
            matchPassages.map((p) => p.id),
            passages.map((p) => p.id),
          ),
          messages: [
            {
              role: "system",
              content: REPORT_REVIEW_INSTRUCTIONS,
            },
            {
              role: "user",
              content: JSON.stringify({
                rubric,
                projectBrief: brief,
                reportExtracts: evidence,
                instructions:
                  "Local checks detect structure, not academic compliance. Cite only supplied report text. Do not treat retrieval scores or detected headings as grades.",
              }),
            },
          ],
        }),
      });
      if (!response.ok)
        throw new HttpException(
          response.status === 429
            ? "AI token quota reached. Retry after one minute; the report was not changed."
            : response.status === 413
              ? "AI request exceeds the provider token limit; the report was not changed."
              : "AI service unavailable. Retry later.",
          response.status === 429 || response.status === 413 ? response.status : 503,
        );
      const body: any = await response.json();
      const raw = JSON.parse(body.choices?.[0]?.message?.content ?? "");
      const projectMatch =
        (await this.priorProjectMatch(project, kind, source.sha256, briefHash)) ??
        resolveProjectMatch(raw.projectMatch, brief, matchPassages, source.text_content);
      const result = {
        ...checkedGroundedReview(raw, source.text_content, passages, rubric),
        projectMatch,
        consistencyFindings: checkedConsistency(raw.consistencyFindings, evidence),
        projectBriefHash: briefHash,
        rubric: kind === "PRESENTATION" ? "presentation-advisory-v1" : FINAL_RUBRIC_ENGINE,
        pipelineVersion: EVIDENCE_PIPELINE,
        retrieval: retrieval.manifest,
        independentChecks,
        sourceSha256: source.sha256,
        reviewSource: source.reviewSource,
        assessmentMode: "evidence-review",
        sourceCharacters: source.text_content.length,
        reviewedCharacters: evidence.length,
      };
      await this.db.$executeRawUnsafe(
        "UPDATE labassist_student.report_check_runs SET status='SUCCEEDED',result=$1::jsonb,finished_at=now() WHERE id=$2::uuid",
        JSON.stringify(result),
        run.id,
      );
      return this.review(actor, project, kind);
    } catch (e) {
      const message =
        e instanceof Error && e.message.startsWith("AI ")
          ? e.message
          : "AI review failed. Retry later; report content was not changed.";
      await this.db.$executeRawUnsafe(
        "UPDATE labassist_student.report_check_runs SET status='FAILED',error_text=$1,finished_at=now() WHERE id=$2::uuid",
        message,
        run.id,
      );
      if (e instanceof HttpException) throw e;
      throw new ServiceUnavailableException(message);
    }
  }
}
