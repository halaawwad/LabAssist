import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Database } from "../../database/database.service";
import { Actor, Role } from "../../common/security/identity";
import { WeeklyContentDto } from "../dto/weekly-report.dto";
export type WeeklyDocument = {
  id: string;
  periodId: string;
  state: string;
  revision: number;
  savedAt?: string;
  draft: WeeklyContentDto | null;
  editableDraft?: { content: WeeklyContentDto; revision: number; savedAt: string } | null;
  submissions: unknown[];
};
@Injectable()
export class WeeklyReportsRepository {
  constructor(private readonly db: Database) {}
  async scope(actor: Actor, project: string) {
    const [row] = await this.db.$queryRaw<
      { writable: boolean; reviewable: boolean }[]
    >`SELECT labassist_student.report_student_can_write(${actor.id}::uuid,p.id) AS writable, (p.status NOT IN ('COMPLETED','ARCHIVED') AND term.starts_on<=(now() AT TIME ZONE 'Asia/Hebron')::date AND (term.ends_on IS NULL OR term.ends_on>=(now() AT TIME ZONE 'Asia/Hebron')::date)) AS reviewable FROM labassist_student.projects p JOIN labassist_student.academic_terms term ON term.id=p.term_id WHERE p.id=${project}::uuid AND ((${actor.role}='STUDENT' AND labassist_student.team_member(${actor.id}::uuid,p.id)) OR (${actor.role}='SUPERVISOR' AND labassist_student.project_supervisor(${actor.id}::uuid,p.id)))`;
    return row;
  }
  periods(project: string, visibleOnly = false) {
    return this.db.$queryRaw<
      {
        id: string;
        weekNumber: number;
        weekStart: string;
        opensAt: string;
        dueAt: string;
        lateUntil: string;
      }[]
    >`SELECT r.id,GREATEST(1,((r.week_start-date_trunc('week',COALESCE(p.weekly_reports_start_on,(p.created_at AT TIME ZONE 'Asia/Hebron')::date))::date)/7)+1)::int AS "weekNumber",r.week_start::text AS "weekStart",r.opens_at AS "opensAt",r.due_at AS "dueAt",r.late_until AS "lateUntil" FROM labassist_student.reporting_periods r JOIN labassist_student.projects p ON p.term_id=r.term_id WHERE p.id=${project}::uuid AND (NOT ${visibleOnly} OR (r.opens_at<=now() AND r.week_start<=(now() AT TIME ZONE 'Asia/Hebron')::date AND r.week_start>=date_trunc('week',COALESCE(p.weekly_reports_start_on,(p.created_at AT TIME ZONE 'Asia/Hebron')::date))::date) OR EXISTS(SELECT 1 FROM labassist_student.report_documents d WHERE d.project_id=p.id AND d.period_id=r.id AND d.deleted_at IS NULL)) ORDER BY r.week_start,r.id`;
  }
  async documents(actor: Actor, project: string, document: string | null = null) {
    const rows = await this.db.$queryRaw<
      { document: WeeklyDocument }[]
    >`SELECT jsonb_build_object('id',d.id,'periodId',d.period_id,'state',d.state,'savedAt',d.updated_at,'revision',d.revision,'draft',CASE WHEN ${actor.role}='STUDENT' THEN d.draft_content ELSE NULL END,'editableDraft',CASE WHEN ${actor.role}='STUDENT' THEN (SELECT jsonb_build_object('content',e.content,'revision',e.revision,'savedAt',e.updated_at) FROM labassist_student.weekly_editable_drafts e WHERE e.document_id=d.id AND e.base_revision=d.revision) ELSE NULL END,'submissions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'versionId',s.version_id,'state',s.state,'submittedAt',s.submitted_at,'submittedBy',s.submitted_by,'firstViewedBy',s.first_viewed_by,'isLate',s.is_late,'firstViewedAt',s.first_viewed_at,'summary',(SELECT left(v.content->>'work',500) FROM labassist_student.report_versions v WHERE v.id=s.version_id),'progress',(SELECT v.content->'progress' FROM labassist_student.report_versions v WHERE v.id=s.version_id),'reviewDecision',(SELECT f.decision FROM labassist_student.report_feedback f WHERE f.submission_id=s.id AND f.kind='REVIEW' ORDER BY f.created_at DESC LIMIT 1)) ORDER BY s.submitted_at DESC,s.id) FROM labassist_student.report_submissions s WHERE s.document_id=d.id AND (${actor.role}='STUDENT' OR s.state<>'WITHDRAWN')),'[]'::jsonb)) AS document FROM labassist_student.report_documents d WHERE d.project_id=${project}::uuid AND d.kind='WEEKLY' AND d.deleted_at IS NULL AND (${document}::uuid IS NULL OR d.id=${document}::uuid) AND (${actor.role}='STUDENT' OR EXISTS(SELECT 1 FROM labassist_student.report_submissions s WHERE s.document_id=d.id AND s.state<>'WITHDRAWN')) ORDER BY d.created_at,d.id`;
    return rows.map((r) => r.document);
  }
  private mutate<T>(
    actor: Actor,
    project: string,
    action: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.db.$transaction(async (tx) => {
      const member = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM labassist_student.project_students WHERE project_id=${project}::uuid AND student_id=${actor.id}::uuid AND left_at IS NULL FOR SHARE`;
      if (!member.length) throw new NotFoundException("Project reports not found.");
      return action(tx);
    });
  }
  async attachments(actor: Actor, project: string, content: WeeklyContentDto) {
    const ids = (content.attachments ?? []).map((file) => file.file_id);
    if (!ids.length) return;
    const rows = await this.db.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.files
      WHERE id=ANY(${Prisma.sql`ARRAY[${Prisma.join(ids)}]::uuid[]`}) AND status='READY'
      AND storage_key LIKE ${`reports/${project}/%`} AND labassist_student.team_member(uploaded_by,${project}::uuid)`;
    if (rows.length !== ids.length) throw new NotFoundException("Report attachment not found.");
  }
  private async saveSnapshot(
    tx: Prisma.TransactionClient,
    actor: Actor,
    document: string,
    revision: number,
    content: WeeklyContentDto,
  ) {
    await tx.$queryRaw`SELECT labassist_student.save_report_draft(${actor.id}::uuid,${document}::uuid,${revision}::int,${JSON.stringify(content)}::jsonb,'{}'::jsonb,NULL,NULL,NULL,${JSON.stringify((content.attachments ?? []).map((file) => ({ file_id: file.file_id, purpose: "ATTACHMENT" })))}::jsonb)`;
  }
  create(actor: Actor, project: string, period: string, content: WeeklyContentDto) {
    return this.mutate(actor, project, async (tx) => {
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.create_report_document(${actor.id}::uuid,${project}::uuid,'WEEKLY',${period}::uuid,${JSON.stringify(content)}::jsonb) AS id`;
      return row.id;
    });
  }
  save(
    actor: Actor,
    project: string,
    document: string,
    revision: number,
    content: WeeklyContentDto,
    editable = false,
    expectedEditable = 0,
  ) {
    return this.mutate(actor, project, async (tx) => {
      const [doc] = await tx.$queryRaw<
        { state: string; revision: number }[]
      >`SELECT state,revision FROM labassist_student.report_documents WHERE id=${document}::uuid FOR UPDATE`;
      if (!doc || doc.revision !== revision)
        throw new ConflictException("Report revision conflict.");
      if (!editable || doc.state === "DRAFT")
        return this.saveSnapshot(tx, actor, document, revision, content);
      const current =
        await tx.$queryRaw`SELECT s.id FROM labassist_student.report_submissions s WHERE s.document_id=${document}::uuid AND s.state='SUBMITTED' AND s.first_viewed_at IS NULL AND NOT EXISTS(SELECT 1 FROM labassist_student.report_feedback f WHERE f.submission_id=s.id AND f.kind='REVIEW')`;
      if (doc.state !== "SUBMITTED" || !Array.isArray(current) || !current.length)
        throw new ConflictException("Reviewed or viewed report is locked.");
      const [copy] = await tx.$queryRaw<
        { revision: number; base_revision: number }[]
      >`SELECT revision,base_revision FROM labassist_student.weekly_editable_drafts WHERE document_id=${document}::uuid FOR UPDATE`;
      if ((copy?.base_revision === revision ? copy.revision : 0) !== expectedEditable)
        throw new ConflictException("Editable draft revision conflict.");
      await tx.$executeRaw`INSERT INTO labassist_student.weekly_editable_drafts(document_id,base_revision,revision,content,updated_by)
        VALUES(${document}::uuid,${revision},1,${JSON.stringify(content)}::jsonb,${actor.id}::uuid)
        ON CONFLICT(document_id) DO UPDATE SET content=excluded.content,revision=CASE WHEN weekly_editable_drafts.base_revision=excluded.base_revision THEN weekly_editable_drafts.revision+1 ELSE 1 END,base_revision=excluded.base_revision,updated_by=excluded.updated_by,updated_at=clock_timestamp()`;
    });
  }
  submit(
    actor: Actor,
    project: string,
    document: string,
    revision: number,
    key: string,
    note: string,
    useEditable = false,
    expectedEditable = 0,
  ) {
    return this.mutate(actor, project, async (tx) => {
      const payload = JSON.stringify({ revision, key, note, expectedEditable, actor: actor.id });
      await tx.$queryRaw`SELECT id FROM labassist_student.report_documents WHERE id=${document}::uuid FOR UPDATE`;
      const [prior] = await tx.$queryRaw<
        { submission_id: string; input_payload: unknown }[]
      >`SELECT submission_id,input_payload FROM labassist_student.weekly_edit_requests WHERE document_id=${document}::uuid AND request_key=${key}::uuid`;
      if (prior) {
        const input = prior.input_payload as Record<string, unknown>;
        if (
          !useEditable ||
          input.revision !== revision ||
          input.key !== key ||
          input.note !== note ||
          input.expectedEditable !== expectedEditable ||
          input.actor !== actor.id
        )
          throw new ConflictException("Submission key reused with different data.");
        return { id: prior.submission_id };
      }
      let submitRevision = revision;
      if (useEditable) {
        const [copy] = await tx.$queryRaw<
          { base_revision: number; revision: number; content: WeeklyContentDto }[]
        >`SELECT base_revision,revision,content FROM labassist_student.weekly_editable_drafts WHERE document_id=${document}::uuid FOR UPDATE`;
        if (!copy || copy.base_revision !== revision || copy.revision !== expectedEditable)
          throw new ConflictException("Editable draft revision conflict.");
        const [submission] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM labassist_student.report_submissions WHERE document_id=${document}::uuid AND state='SUBMITTED' AND first_viewed_at IS NULL`;
        if (!submission) throw new ConflictException("Viewed report is locked.");
        await tx.$queryRaw`SELECT labassist_student.revise_weekly_report(${actor.id}::uuid,${submission.id}::uuid,${revision}::int,false,false)`;
        const [reopened] = await tx.$queryRaw<
          { revision: number }[]
        >`SELECT revision FROM labassist_student.report_documents WHERE id=${document}::uuid`;
        await this.saveSnapshot(tx, actor, document, reopened.revision, copy.content);
        const [saved] = await tx.$queryRaw<
          { revision: number }[]
        >`SELECT revision FROM labassist_student.report_documents WHERE id=${document}::uuid`;
        submitRevision = saved.revision;
      }
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.submit_report(${actor.id}::uuid,${document}::uuid,${submitRevision}::int,${key}::uuid,${note}) AS id`;
      if (useEditable) {
        await tx.$executeRaw`INSERT INTO labassist_student.weekly_edit_requests(document_id,request_key,actor_id,input_payload,submission_id) VALUES(${document}::uuid,${key}::uuid,${actor.id}::uuid,${payload}::jsonb,${row.id}::uuid)`;
        await tx.$executeRaw`DELETE FROM labassist_student.weekly_editable_drafts WHERE document_id=${document}::uuid`;
      }
      return row;
    });
  }
  async submissionInfo(document: string, submission: string) {
    const [row] = await this.db.$queryRaw<
      { id: string; state: string }[]
    >`SELECT id,state FROM labassist_student.report_submissions WHERE document_id=${document}::uuid AND id=${submission}::uuid`;
    return row;
  }
  open(actor: Actor, submission: string) {
    return this.db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<
        { content: WeeklyContentDto }[]
      >`SELECT labassist_student.open_report_submission(${actor.id}::uuid,${submission}::uuid) AS content`;
      const [info] = await tx.$queryRaw<
        {
          id: string;
          versionId: string;
          state: string;
          firstViewedAt: string | null;
          submittedAt: string;
          isLate: boolean;
        }[]
      >`SELECT id,version_id AS "versionId",state,first_viewed_at AS "firstViewedAt",submitted_at AS "submittedAt",is_late AS "isLate" FROM labassist_student.report_submissions WHERE id=${submission}::uuid`;
      const feedback = await tx.$queryRaw<
        { id: string; body: string; decision: string; revision: number }[]
      >`SELECT f.id,f.body,f.decision,f.revision,f.created_by AS "createdBy",a.full_name AS "createdByName",f.created_at AS "createdAt" FROM labassist_student.report_feedback f LEFT JOIN labassist_student.accounts a ON a.id=f.created_by WHERE f.submission_id=${submission}::uuid ORDER BY f.created_at,f.id`;
      return { ...info, content: row.content, feedback };
    });
  }
  revise(actor: Actor, project: string, submission: string, revision: number, withdraw: boolean) {
    return this.mutate(actor, project, async (tx) => {
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.revise_weekly_report(${actor.id}::uuid,${submission}::uuid,${revision}::int,${withdraw},false) AS id`;
      await tx.$executeRaw`DELETE FROM labassist_student.weekly_editable_drafts WHERE document_id IN (SELECT document_id FROM labassist_student.report_submissions WHERE id=${submission}::uuid)`;
      return row;
    });
  }
  async review(actor: Actor, submission: string, key: string, body: string, decision: string) {
    return this.db.$transaction(async (tx) => {
      const allowed = await tx.$queryRaw<{ id: string }[]>`
        SELECT p.id FROM labassist_student.report_submissions s
        JOIN labassist_student.report_documents d ON d.id=s.document_id
        JOIN labassist_student.projects p ON p.id=d.project_id
        JOIN labassist_student.academic_terms term ON term.id=p.term_id
        JOIN labassist_student.project_supervisors ps ON ps.project_id=p.id AND ps.supervisor_id=${actor.id}::uuid
        WHERE s.id=${submission}::uuid AND p.status NOT IN ('COMPLETED','ARCHIVED')
          AND term.starts_on<=(now() AT TIME ZONE 'Asia/Hebron')::date
          AND (term.ends_on IS NULL OR term.ends_on>=(now() AT TIME ZONE 'Asia/Hebron')::date)
        FOR SHARE OF p,term,ps
      `;
      if (!allowed.length)
        throw new ConflictException("Project reports are read-only or supervision changed.");
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.add_report_feedback(${actor.id}::uuid,${submission}::uuid,${key}::uuid,'REVIEW',${body},${decision}) AS id`;
      return row;
    });
  }
}
