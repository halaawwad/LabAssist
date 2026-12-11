import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Database } from "../../database/database.service";
import { Actor } from "../../common/security/identity";
import {
  ReportWorkspaceKind,
  SaveReportWorkspaceDto,
  SubmitReportWorkspaceDto,
  ReportWindowDto,
  ReopenReportWorkspaceDto,
} from "../dto/report-workspace.dto";
@Injectable()
export class ReportWorkspacesRepository {
  constructor(private readonly db: Database) {}
  async importExists(project: string, kind: string, id: unknown) {
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) return false;
    const rows = await this.db.$queryRawUnsafe<any[]>(
      "SELECT id FROM labassist_student.report_imports WHERE id=$1::uuid AND project_id=$2::uuid AND kind=$3",
      id,
      project,
      kind,
    );
    return rows.length === 1;
  }
  async validateAssets(project: string, ids: string[]) {
    if (!ids.length) return;
    const rows = await this.db.$queryRaw<
      { id: string }[]
    >`SELECT id FROM labassist_student.files WHERE id=ANY(${Prisma.sql`ARRAY[${Prisma.join(ids)}]::uuid[]`}) AND status='READY' AND storage_key LIKE ${"reports/" + project + "/%"}`;
    if (rows.length !== ids.length) throw new NotFoundException("Report asset not found.");
  }
  async read(actor: Actor, project: string, kind: ReportWorkspaceKind) {
    const [row] = await this.db.$queryRaw<{ document: Record<string, unknown> }[]>`
      SELECT jsonb_build_object('id',d.id,'kind',d.kind,'revision',d.revision,'state',d.state,
        'savedAt',d.updated_at,'content',CASE WHEN ${actor.role}='STUDENT' THEN d.draft_content ELSE NULL END,
        'window',(SELECT jsonb_build_object('revision',w.revision,'isOpen',w.is_open,'closesAt',w.closes_at) FROM labassist_student.report_submission_windows w WHERE w.project_id=d.project_id AND w.kind=d.kind),
        'submissions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'state',s.state,'submittedAt',s.submitted_at,'firstViewedAt',s.first_viewed_at,'versionId',s.version_id,'versionNumber',(SELECT v.version_number FROM labassist_student.report_versions v WHERE v.id=s.version_id),'reviewDecision',(SELECT f.decision FROM labassist_student.report_feedback f WHERE f.submission_id=s.id AND f.kind='REVIEW' ORDER BY f.created_at DESC,f.id DESC LIMIT 1),'reviewedAt',(SELECT f.created_at FROM labassist_student.report_feedback f WHERE f.submission_id=s.id AND f.kind='REVIEW' ORDER BY f.created_at DESC,f.id DESC LIMIT 1)) ORDER BY s.submitted_at DESC,s.id)
          FROM labassist_student.report_submissions s WHERE s.document_id=d.id AND (${actor.role}='STUDENT' OR s.state<>'WITHDRAWN')),'[]'::jsonb)) AS document
      FROM labassist_student.report_documents d WHERE d.project_id=${project}::uuid AND d.kind=${kind} AND d.deleted_at IS NULL
        AND (${actor.role}='STUDENT' OR EXISTS(SELECT 1 FROM labassist_student.report_submissions s WHERE s.document_id=d.id AND s.state<>'WITHDRAWN'))`;
    return row?.document ?? null;
  }
  async drafts(project: string, kind: ReportWorkspaceKind) {
    return this.db.$queryRaw<{ id: string; name: string; savedAt: Date }[]>`
      SELECT b.version_id AS id,b.name,b.created_at AS "savedAt"
      FROM labassist_student.report_saved_drafts b
      JOIN labassist_student.report_versions v ON v.id=b.version_id
      JOIN labassist_student.report_documents d ON d.id=v.document_id
      WHERE d.project_id=${project}::uuid AND d.kind=${kind} AND d.deleted_at IS NULL AND b.deleted_at IS NULL
      ORDER BY b.created_at DESC,b.id DESC`;
  }
  async removeDraft(actor: Actor, project: string, kind: ReportWorkspaceKind, versionId: string) {
    return this.mutate(actor, project, false, async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT b.id FROM labassist_student.report_saved_drafts b
        JOIN labassist_student.report_versions v ON v.id=b.version_id JOIN labassist_student.report_documents d ON d.id=v.document_id
        WHERE b.version_id=${versionId}::uuid AND d.project_id=${project}::uuid AND d.kind=${kind} AND d.deleted_at IS NULL FOR UPDATE OF b`;
      if (!rows.length) throw new NotFoundException("Saved draft not found.");
      await tx.$executeRaw`UPDATE labassist_student.report_saved_drafts SET deleted_at=COALESCE(deleted_at,now()),deleted_by=COALESCE(deleted_by,${actor.id}::uuid) WHERE version_id=${versionId}::uuid`;
      return { removed: true };
    });
  }
  async windowState(project: string, kind: ReportWorkspaceKind) {
    const [row] = await this.db.$queryRaw<
      { revision: number; isOpen: boolean; closesAt: Date | null }[]
    >`SELECT revision,is_open AS "isOpen",closes_at AS "closesAt" FROM labassist_student.report_submission_windows WHERE project_id=${project}::uuid AND kind=${kind}`;
    return row ?? { revision: -1, isOpen: false, closesAt: null };
  }
  private mutate<T>(
    actor: Actor,
    project: string,
    staff: boolean,
    action: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${project},0))::text`;
      // Serialize scope changes with report writes, including semester closure and reassignment.
      const rows = staff
        ? await tx.$queryRaw<
            { id: string }[]
          >`SELECT p.id FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id JOIN labassist_student.project_supervisors m ON m.project_id=p.id AND m.supervisor_id=${actor.id}::uuid WHERE p.id=${project}::uuid AND p.status NOT IN ('COMPLETED','ARCHIVED') AND t.starts_on<=(now() AT TIME ZONE 'Asia/Hebron')::date AND (t.ends_on IS NULL OR t.ends_on>=(now() AT TIME ZONE 'Asia/Hebron')::date) FOR SHARE OF p,t,m`
        : await tx.$queryRaw<
            { id: string }[]
          >`SELECT p.id FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id JOIN labassist_student.project_students m ON m.project_id=p.id AND m.student_id=${actor.id}::uuid AND m.left_at IS NULL WHERE p.id=${project}::uuid AND labassist_student.report_student_can_write(${actor.id}::uuid,p.id) FOR SHARE OF p,t,m`;
      if (!rows.length)
        throw new ConflictException("Project reports are read-only or membership changed.");
      return action(tx);
    });
  }
  save(actor: Actor, project: string, kind: ReportWorkspaceKind, input: SaveReportWorkspaceDto) {
    return this.mutate(actor, project, false, async (tx) => {
      if (kind === "FINAL") {
        const meta = input.content.meta as
          { students?: { name?: string; number?: string }[]; supervisor?: string } | undefined;
        if (meta?.students !== undefined) {
          const people = await tx.$queryRaw<
            { name: string; number: string }[]
          >`SELECT a.full_name AS name,a.university_number AS number FROM labassist_student.project_students m JOIN labassist_student.accounts a ON a.id=m.student_id WHERE m.project_id=${project}::uuid AND m.left_at IS NULL`;
          const canonical = (rows: { name?: string; number?: string }[]) =>
            rows
              .map(
                (p) =>
                  `${typeof p?.number === "string" ? p.number.trim() : ""}:${typeof p?.name === "string" ? p.name.trim() : ""}`,
              )
              .sort();
          if (
            !Array.isArray(meta.students) ||
            JSON.stringify(canonical(meta.students)) !== JSON.stringify(canonical(people))
          )
            throw new BadRequestException(
              "Report students must match the department-managed project roster.",
            );
        }
        if (meta?.supervisor !== undefined) {
          const people = await tx.$queryRaw<
            { name: string }[]
          >`SELECT a.full_name AS name FROM labassist_student.project_supervisors m JOIN labassist_student.accounts a ON a.id=m.supervisor_id WHERE m.project_id=${project}::uuid`;
          if (
            typeof meta.supervisor !== "string" ||
            JSON.stringify(meta.supervisor.split(/\s*\/\s*/).sort()) !==
              JSON.stringify(people.map((p) => p.name).sort())
          )
            throw new BadRequestException(
              "Report supervisors must match the department-managed project assignment.",
            );
        }
      }
      // One shared document per project/kind; a parallel initial save must conflict, never overwrite.
      let [doc] = await tx.$queryRaw<
        {
          id: string;
          revision: number;
          appearance: unknown;
          template_id: string | null;
          template_version: number | null;
          imported_file_id: string | null;
        }[]
      >`SELECT id,revision,appearance,template_id,template_version,imported_file_id FROM labassist_student.report_documents WHERE project_id=${project}::uuid AND kind=${kind} FOR UPDATE`;
      if (!doc) {
        if (input.expectedRevision !== -1) throw new ConflictException("Report revision conflict.");
        const [created] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT labassist_student.create_report_document(${actor.id}::uuid,${project}::uuid,${kind},NULL,${JSON.stringify(input.content)}::jsonb) AS id`;
        [doc] = await tx.$queryRaw<
          {
            id: string;
            revision: number;
            appearance: unknown;
            template_id: string | null;
            template_version: number | null;
            imported_file_id: string | null;
          }[]
        >`SELECT id,revision,appearance,template_id,template_version,imported_file_id FROM labassist_student.report_documents WHERE id=${created.id}::uuid`;
      } else {
        if (doc.revision !== input.expectedRevision)
          throw new ConflictException("Report revision conflict.");
        const [assets] = await tx.$queryRaw<
          { value: unknown }[]
        >`SELECT COALESCE(jsonb_agg(jsonb_build_object('file_id',f.file_id,'purpose',f.purpose,'content_key',f.content_key)),'[]'::jsonb) AS value FROM labassist_student.report_version_files f JOIN labassist_student.report_versions v ON v.id=f.version_id WHERE v.document_id=${doc.id}::uuid AND v.document_revision=${input.expectedRevision}::int`;
        assets.value = [
          ...(assets.value as { file_id: string; purpose: string; content_key: string }[]).filter(
            (item) => item.content_key !== "labassist-report-asset-v1",
          ),
          ...(input.assetIds ?? []).map((id) => ({
            file_id: id,
            purpose: "ATTACHMENT",
            content_key: "labassist-report-asset-v1",
          })),
        ];
        await tx.$queryRaw`SELECT labassist_student.save_report_draft(${actor.id}::uuid,${doc.id}::uuid,${input.expectedRevision}::int,${JSON.stringify(input.content)}::jsonb,${JSON.stringify(doc.appearance)}::jsonb,${doc.template_id},${doc.template_version}::int,${doc.imported_file_id}::uuid,${JSON.stringify(assets.value)}::jsonb)`;
      }
      if (input.expectedRevision === -1 && input.assetIds?.length) {
        const [version] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM labassist_student.report_versions WHERE document_id=${doc.id}::uuid AND document_revision=${doc.revision}::int`;
        for (const id of input.assetIds)
          await tx.$executeRaw`INSERT INTO labassist_student.report_version_files(version_id,file_id,purpose,content_key,attached_by,storage_key,original_name,mime_type,byte_size,sha256) VALUES(${version.id}::uuid,${id}::uuid,'ATTACHMENT','labassist-report-asset-v1',${actor.id}::uuid,'','','',0,repeat('0',64))`;
      }
      const [saved] = await tx.$queryRaw<
        { id: string; revision: number; state: string; savedAt: Date; content: unknown }[]
      >`SELECT id,revision,state,updated_at AS "savedAt",draft_content AS content FROM labassist_student.report_documents WHERE id=${doc.id}::uuid`;
      if (input.draftName) {
        await tx.$executeRaw`INSERT INTO labassist_student.report_saved_drafts(version_id,name,created_by)
          SELECT v.id,${input.draftName.trim()},${actor.id}::uuid FROM labassist_student.report_versions v
          WHERE v.document_id=${doc.id}::uuid AND v.document_revision=${saved.revision}::int
          AND NOT EXISTS (
            SELECT 1 FROM labassist_student.report_saved_drafts b JOIN labassist_student.report_versions prior ON prior.id=b.version_id
            WHERE prior.document_id=v.document_id AND b.deleted_at IS NULL
            AND (prior.content - 'savedAt' - 'submittedAt' - 'status') = (v.content - 'savedAt' - 'submittedAt' - 'status')
          )`;
      }
      return saved;
    });
  }
  private async document(tx: Prisma.TransactionClient, project: string, kind: ReportWorkspaceKind) {
    const [doc] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM labassist_student.report_documents WHERE project_id=${project}::uuid AND kind=${kind} AND deleted_at IS NULL`;
    if (!doc) throw new NotFoundException("Report draft not found.");
    return doc.id;
  }
  submit(
    actor: Actor,
    project: string,
    kind: ReportWorkspaceKind,
    input: SubmitReportWorkspaceDto,
  ) {
    return this.mutate(actor, project, false, async (tx) => {
      const id = await this.document(tx, project, kind);
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.submit_report(${actor.id}::uuid,${id}::uuid,${input.expectedRevision}::int,${input.requestKey}::uuid,${input.note}) AS id`;
      return row;
    });
  }
  window(actor: Actor, project: string, kind: ReportWorkspaceKind, input: ReportWindowDto) {
    return this.mutate(actor, project, true, async (tx) => {
      const [row] = await tx.$queryRaw<
        { revision: number }[]
      >`SELECT labassist_student.set_report_window(${actor.id}::uuid,${project}::uuid,${kind},${input.expectedRevision}::int,${input.isOpen},${input.closesAt ?? null}::timestamptz) AS revision`;
      return row;
    });
  }
  reopen(
    actor: Actor,
    project: string,
    kind: ReportWorkspaceKind,
    input: ReopenReportWorkspaceDto,
  ) {
    return this.mutate(actor, project, true, async (tx) => {
      const id = await this.document(tx, project, kind);
      const [row] = await tx.$queryRaw<
        { revision: number }[]
      >`SELECT labassist_student.reopen_report(${actor.id}::uuid,${id}::uuid,${input.expectedRevision}::int) AS revision`;
      return row;
    });
  }
  comment(actor: Actor, project: string, submission: string, key: string, body: string) {
    return this.mutate(actor, project, true, async (tx) => {
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.add_report_feedback(${actor.id}::uuid,${submission}::uuid,${key}::uuid,'COMMENT',${body},NULL) AS id`;
      return row;
    });
  }
  async criteriaFor(actor: Actor, submission: string) {
    const [row] = await this.db.$queryRaw<
      { runId: string; criteria: Record<string, boolean> }[]
    >`SELECT c.id AS "runId",c.result->'criteria' AS criteria FROM labassist_student.report_check_runs c JOIN labassist_student.report_submissions s ON s.version_id=c.version_id WHERE s.id=${submission}::uuid AND c.requested_by=${actor.id}::uuid AND c.engine='labassist-supervisor-checklist-v1' AND c.status='SUCCEEDED' ORDER BY c.created_at DESC,c.id DESC LIMIT 1`;
    return row ?? { runId: null, criteria: {} };
  }
  checklist(
    actor: Actor,
    project: string,
    submission: string,
    input: { requestKey: string; expectedRunId?: string | null; criteria: Record<string, boolean> },
  ) {
    return this.mutate(actor, project, true, async (tx) => {
      const [item] = await tx.$queryRaw<
        { version_id: string }[]
      >`SELECT s.version_id FROM labassist_student.report_submissions s JOIN labassist_student.report_documents d ON d.id=s.document_id WHERE s.id=${submission}::uuid AND d.project_id=${project}::uuid AND s.state='SUBMITTED' FOR UPDATE OF d,s`;
      if (!item) throw new ConflictException("Only the current submitted version can be reviewed.");
      const result = JSON.stringify({ criteria: input.criteria });
      const [prior] = await tx.$queryRaw<
        { matches: boolean }[]
      >`SELECT (version_id=${item.version_id}::uuid AND requested_by=${actor.id}::uuid AND engine='labassist-supervisor-checklist-v1' AND result=${result}::jsonb) AS matches FROM labassist_student.report_check_runs WHERE id=${input.requestKey}::uuid`;
      if (prior) {
        if (!prior.matches)
          throw new ConflictException("Checklist key reused with different data.");
        return { runId: input.requestKey, criteria: input.criteria };
      }
      const [latest] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM labassist_student.report_check_runs WHERE version_id=${item.version_id}::uuid AND requested_by=${actor.id}::uuid AND engine='labassist-supervisor-checklist-v1' ORDER BY created_at DESC,id DESC LIMIT 1`;
      if ((latest?.id ?? null) !== (input.expectedRunId ?? null))
        throw new ConflictException("Checklist revision conflict.");
      await tx.$executeRaw`INSERT INTO labassist_student.report_check_runs(id,version_id,requested_by,kind,engine) VALUES(${input.requestKey}::uuid,${item.version_id}::uuid,${actor.id}::uuid,'ABET','labassist-supervisor-checklist-v1')`;
      await tx.$executeRaw`UPDATE labassist_student.report_check_runs SET status='SUCCEEDED',result=${result}::jsonb WHERE id=${input.requestKey}::uuid`;
      return { runId: input.requestKey, criteria: input.criteria };
    });
  }
  async versions(
    actor: Actor,
    project: string,
    kind: ReportWorkspaceKind,
    limit: number,
    before?: number,
  ) {
    const rows = await this.db.$queryRaw<
      { id: string; number: number; revision: number; savedAt: Date }[]
    >`SELECT v.id,v.version_number AS number,v.document_revision AS revision,v.created_at AS "savedAt" FROM labassist_student.report_versions v JOIN labassist_student.report_documents d ON d.id=v.document_id WHERE d.project_id=${project}::uuid AND d.kind=${kind} AND d.deleted_at IS NULL AND (${before ?? null}::int IS NULL OR v.version_number<${before ?? null}::int) AND (${actor.role}='STUDENT' OR EXISTS(SELECT 1 FROM labassist_student.report_submissions s WHERE s.version_id=v.id AND s.state<>'WITHDRAWN')) ORDER BY v.version_number DESC LIMIT ${limit + 1}`;
    return {
      items: rows.slice(0, limit),
      nextBefore: rows.length > limit ? rows[limit - 1].number : null,
    };
  }
  async version(actor: Actor, project: string, kind: ReportWorkspaceKind, id: string) {
    const [row] = await this.db.$queryRaw<
      { id: string; number: number; content: unknown; appearance: unknown }[]
    >`SELECT v.id,v.version_number AS number,v.content,v.appearance FROM labassist_student.report_versions v JOIN labassist_student.report_documents d ON d.id=v.document_id WHERE d.project_id=${project}::uuid AND d.kind=${kind} AND d.deleted_at IS NULL AND v.id=${id}::uuid AND (${actor.role}='STUDENT' OR EXISTS(SELECT 1 FROM labassist_student.report_submissions s WHERE s.version_id=v.id AND s.state<>'WITHDRAWN'))`;
    if (!row) throw new NotFoundException("Report version not found.");
    return row;
  }
  restore(
    actor: Actor,
    project: string,
    kind: ReportWorkspaceKind,
    input: { expectedRevision: number; versionId: string },
  ) {
    return this.mutate(actor, project, false, async (tx) => {
      const [version] = await tx.$queryRaw<
        {
          document_id: string;
          content: unknown;
          appearance: unknown;
          template_id: string | null;
          template_version: number | null;
          imported_file_id: string | null;
        }[]
      >`SELECT v.document_id,v.content,v.appearance,v.template_id,v.template_version,v.imported_file_id FROM labassist_student.report_versions v JOIN labassist_student.report_documents d ON d.id=v.document_id WHERE v.id=${input.versionId}::uuid AND d.project_id=${project}::uuid AND d.kind=${kind} AND d.deleted_at IS NULL`;
      if (!version) throw new NotFoundException("Report version not found.");
      const [assets] = await tx.$queryRaw<
        { value: unknown }[]
      >`SELECT COALESCE(jsonb_agg(jsonb_build_object('file_id',file_id,'purpose',purpose,'content_key',content_key)),'[]'::jsonb) AS value FROM labassist_student.report_version_files WHERE version_id=${input.versionId}::uuid`;
      // Legacy source snapshots use section.text; keep every original metadata field.
      const original = version.content as Record<string, unknown>;
      const content =
        kind === "FINAL" && Array.isArray(original.sections)
          ? {
              ...original,
              sections: original.sections.map((section: any) => ({
                ...section,
                blocks: Array.isArray(section.blocks)
                  ? section.blocks
                  : typeof section.text === "string" && section.text
                    ? [{ id: section.id + "-text", kind: "paragraph", text: section.text }]
                    : [],
              })),
            }
          : original;
      await tx.$queryRaw`SELECT labassist_student.save_report_draft(${actor.id}::uuid,${version.document_id}::uuid,${input.expectedRevision}::int,${JSON.stringify(content)}::jsonb,${JSON.stringify(version.appearance)}::jsonb,${version.template_id},${version.template_version}::int,${version.imported_file_id}::uuid,${JSON.stringify(assets.value)}::jsonb)`;
      return { restored: true };
    });
  }
  async submission(project: string, kind: ReportWorkspaceKind, id: string) {
    const [row] = await this.db.$queryRaw<
      { id: string; state: string }[]
    >`SELECT s.id,s.state FROM labassist_student.report_submissions s JOIN labassist_student.report_documents d ON d.id=s.document_id WHERE s.id=${id}::uuid AND d.project_id=${project}::uuid AND d.kind=${kind} AND d.deleted_at IS NULL`;
    return row;
  }
}
