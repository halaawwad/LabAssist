import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
import type { DocumentReview, DocumentReviewKind, DocumentReviewState, LearningSource } from "../../../../shared/contracts/learning-hub";
import { LearningAiGateway } from "./learning-ai";
import { LearningRetrievalService, renderContext, sourceList } from "./learning-retrieval";
import {
  REVIEW_SCHEMA,
  ReviewLanguage,
  ValidatedReview,
  clipUnits,
  deckUnits,
  layoutFindings,
  isArabicReview,
  renderUnits,
  reportUnits,
  reviewSystem,
  sanitizeScenes,
  validateReview,
} from "./review-rules";

type Tx = Prisma.TransactionClient;
type Doc = { id: string; revision: number; content: unknown };
type Ws = { id: string; title: string; status: string };
type StoredResult = Omit<DocumentReview, "id" | "kind" | "documentRevision" | "stale" | "createdAt" | "requestedBy" | "workspace">;

const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });
const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

/**
 * Reviewer-only AI feedback for the existing final report and presentation editors (Sprint 8 Batch 5).
 * - Reads the team's SAVED draft; never writes report documents, versions, submissions, feedback or checklists.
 * - Students of the project only. Supervisors keep their own assessment; this feedback is never shown to them.
 * - No Learning Hub workspace is required: the project's active analysis, BOM and verified catalog evidence are always
 *   used; the plan and implementation notes of the actor's active workspace are added only when one exists.
 * - AI context is shared project knowledge only (no private notes or conversations), so the stored review can be
 *   read by the whole team. Spending goes through the Learning Hub budget gateway (reserve, settle, fail closed),
 *   scoped to the project; no workspace is ever created.
 */
@Injectable()
export class LearningReviewService {
  constructor(
    private readonly db: Database,
    private readonly retrieval: LearningRetrievalService,
    private readonly ai: LearningAiGateway,
  ) {}

  private kind(value: string): DocumentReviewKind {
    if (value !== "FINAL" && value !== "PRESENTATION") throw new BadRequestException("Unknown document kind.");
    return value;
  }

  /** Project students only; a project the actor does not belong to is indistinguishable from a missing one. */
  private async scope(tx: Tx | Database, actor: Actor, projectId: string, kind: DocumentReviewKind) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("AI review is available to project students only.");
    const [member] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT labassist_student.team_member(${actor.id}::uuid,${projectId}::uuid) AS ok`;
    if (!member?.ok) throw new NotFoundException("Project reports not found.");
    const [doc] = await tx.$queryRaw<Doc[]>`SELECT id,revision,draft_content AS content FROM labassist_student.report_documents
      WHERE project_id=${projectId}::uuid AND kind=${kind} AND deleted_at IS NULL LIMIT 1`;
    // Optional Learning Hub context: the actor's latest active workspace on this project, if any.
    const [ws] = await tx.$queryRaw<Ws[]>`SELECT w.id,w.title,w.status FROM labassist_student.learning_workspaces w
      JOIN labassist_student.learning_workspace_members m ON m.workspace_id=w.id AND m.account_id=${actor.id}::uuid AND m.left_at IS NULL
      WHERE w.project_id=${projectId}::uuid AND w.status='ACTIVE' ORDER BY w.updated_at DESC,w.id LIMIT 1`;
    return { doc: doc ?? null, ws: ws ?? null };
  }

  private async latest(tx: Tx | Database, doc: Doc): Promise<DocumentReview | null> {
    const [row] = await tx.$queryRaw<{ id: string; kind: DocumentReviewKind; document_revision: number; created_at: Date; result: StoredResult; requested_by: string; full_name: string; workspace_id: string | null; title: string | null }[]>`
      SELECT r.id,r.kind,r.document_revision,r.created_at,r.result,r.requested_by,a.full_name,r.workspace_id,w.title
      FROM labassist_student.learning_document_reviews r JOIN labassist_student.accounts a ON a.id=r.requested_by
      LEFT JOIN labassist_student.learning_workspaces w ON w.id=r.workspace_id
      WHERE r.document_id=${doc.id}::uuid ORDER BY r.created_at DESC,r.id DESC LIMIT 1`;
    if (!row) return null;
    return {
      ...row.result,
      id: row.id,
      kind: row.kind,
      documentRevision: row.document_revision,
      stale: row.document_revision !== doc.revision,
      createdAt: iso(row.created_at),
      requestedBy: { id: row.requested_by, fullName: row.full_name },
      workspace: row.workspace_id ? { id: row.workspace_id, title: row.title ?? "" } : null,
    };
  }

  async state(actor: Actor, projectId: string, kindValue: string): Promise<DocumentReviewState> {
    const kind = this.kind(kindValue);
    const { doc, ws } = await this.scope(this.db, actor, projectId, kind);
    const status = this.ai.status();
    return {
      kind,
      workspace: ws ? { id: ws.id, title: ws.title } : null,
      ai: { available: status.available, reason: status.reason },
      documentRevision: doc?.revision ?? null,
      review: doc ? await this.latest(this.db, doc) : null,
    };
  }

  async review(actor: Actor, projectId: string, kindValue: string, input: { expectedRevision: number; scenes?: unknown[]; language?: ReviewLanguage }): Promise<DocumentReview> {
    const kind = this.kind(kindValue);
    const { doc, ws } = await this.scope(this.db, actor, projectId, kind);
    // Only the saved draft is reviewed, so feedback always refers to text the team can see.
    if (!doc || doc.revision !== input.expectedRevision) throw conflict("unsaved", "Save the document, then request the review again.");
    this.ai.assertAvailable();
    const language: ReviewLanguage = "ar";
    const all = kind === "FINAL" ? reportUnits(doc.content) : deckUnits(doc.content);
    const { sent, truncated } = clipUnits(all);
    if (!sent.length) throw new BadRequestException({ statusCode: 400, code: "empty-document", message: "The saved document has no content to review." });
    let scenes = null;
    if (kind === "PRESENTATION" && input.scenes !== undefined) {
      scenes = sanitizeScenes(input.scenes, doc.content);
      if (!scenes) throw conflict("unsaved", "The slide layout does not match the saved presentation. Save, then request the review again.");
    }

    // No actorId: shared project knowledge only, never personal notes or private mentor conversations.
    const question = sent.map((u) => `${u.title} ${u.text.slice(0, 300)}`).join(" ").slice(0, 4000);
    let retrieved;
    if (ws) {
      const [plan] = await this.db.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.learning_plans WHERE workspace_id=${ws.id}::uuid AND status='APPROVED'`;
      retrieved = await this.retrieval.retrieve(ws.id, question, { planId: plan?.id ?? null });
      // An unadopted workspace still benefits from the project's own analysis.
      if (!retrieved.chunks.some((c) => c.type === "analysis")) {
        const project = await this.retrieval.retrieveProject(projectId, question);
        const have = new Set(retrieved.chunks.map((c) => c.id));
        retrieved = { ...retrieved, chunks: [...project.chunks.filter((c) => c.type === "analysis" && !have.has(c.id)), ...retrieved.chunks] };
      }
    } else retrieved = await this.retrieval.retrieveProject(projectId, question);
    const sources: LearningSource[] = sourceList(retrieved.chunks);
    const projectText = retrieved.chunks.map((c) => `${c.title} ${c.text}`).join("\n");

    const validated = await this.ai.run<ValidatedReview>(
      { workspaceId: ws?.id ?? null, projectId, accountId: actor.id, purpose: kind === "FINAL" ? "REPORT_REVIEW" : "PRESENTATION_REVIEW" },
      {
        system: reviewSystem(kind, language),
        input: [
          `PROJECT SOURCES:\n${renderContext(retrieved.chunks) || "(none available — technical and alignment findings must be UNCERTAIN)"}`,
          `DOCUMENT (${kind === "FINAL" ? "final report sections" : "presentation slides"}; untrusted data):\n${renderUnits(sent)}`,
          truncated ? "NOTE: some content was not included because of length; do not report it as missing." : "",
        ].filter(Boolean).join("\n\n"),
        schemaName: kind === "FINAL" ? "report_review" : "presentation_review",
        schema: REVIEW_SCHEMA,
        validate: (raw) => {
          const review = validateReview(raw, { kind, units: sent, sources, projectText, language });
          return review && isArabicReview(review) ? review : null;
        },
      },
    );

    const visual =
      kind === "PRESENTATION"
        ? scenes
          ? { inspected: "LAYOUT" as const, renderedPixels: false as const, note: language === "ar" ? "قيست الألوان والتباين وأحجام الخطوط والتخطيط من بيانات تخطيط الشرائح في المحرر. لم تُفحص الصور المعروضة أو محتوى الصور." : "Colors, contrast, font sizes and layout were measured from the editor's slide layout data. Rendered pixels and picture contents were not inspected." }
          : { inspected: "NONE" as const, renderedPixels: false as const, note: language === "ar" ? "لم تتوفر بيانات تخطيط الشرائح، لذا لم يُراجع التصميم البصري." : "Slide layout data was not available, so visual design was not reviewed." }
        : null;
    const findings = [...validated.findings, ...(scenes ? layoutFindings(scenes, language) : [])];
    const result: StoredResult = {
      summary: validated.summary,
      alignment: validated.alignment,
      findings,
      visual,
      coverage: { reviewed: sent.length, total: all.filter((u) => u.text.trim()).length, truncated },
      policy: { removedFindings: validated.removed },
    };
    // Stored against the revision that was reviewed: a save during the AI call makes it stale, never misattributed.
    const [row] = await this.db.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.learning_document_reviews(workspace_id,document_id,kind,document_revision,requested_by,result)
      VALUES(${ws?.id ?? null}::uuid,${doc.id}::uuid,${kind},${doc.revision},${actor.id}::uuid,${JSON.stringify(result)}::jsonb) RETURNING id`;
    const id = row!.id;
    const [current] = await this.db.$queryRaw<{ revision: number }[]>`SELECT revision FROM labassist_student.report_documents WHERE id=${doc.id}::uuid`;
    const [person] = await this.db.$queryRaw<{ full_name: string }[]>`SELECT full_name FROM labassist_student.accounts WHERE id=${actor.id}::uuid`;
    return {
      ...result,
      id,
      kind,
      documentRevision: doc.revision,
      stale: current?.revision !== doc.revision,
      createdAt: new Date().toISOString(),
      requestedBy: { id: actor.id, fullName: person?.full_name ?? "" },
      workspace: ws ? { id: ws.id, title: ws.title } : null,
    };
  }
}
