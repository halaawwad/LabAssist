import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Database } from "../../database/database.service";
import { Actor, Role } from "../../common/security/identity";
import { WeeklyContentDto } from "../dto/weekly-report.dto";
export type WeeklyDocument = {
  id: string;
  periodId: string;
  state: string;
  revision: number;
  draft: WeeklyContentDto | null;
  submissions: unknown[];
};
@Injectable()
export class WeeklyReportsRepository {
  constructor(private readonly db: Database) {}
  async scope(actor: Actor, project: string) {
    const [row] = await this.db.$queryRaw<
      { writable: boolean }[]
    >`SELECT labassist_student.report_student_can_write(${actor.id}::uuid,p.id) AS writable FROM labassist_student.projects p WHERE p.id=${project}::uuid AND ((${actor.role}='STUDENT' AND labassist_student.team_member(${actor.id}::uuid,p.id)) OR (${actor.role}='SUPERVISOR' AND labassist_student.project_supervisor(${actor.id}::uuid,p.id)))`;
    return row;
  }
  periods(project: string) {
    return this.db.$queryRaw<
      {
        id: string;
        weekNumber: number;
        weekStart: string;
        opensAt: string;
        dueAt: string;
        lateUntil: string;
      }[]
    >`SELECT r.id,r.week_number AS "weekNumber",r.week_start::text AS "weekStart",r.opens_at AS "opensAt",r.due_at AS "dueAt",r.late_until AS "lateUntil" FROM labassist_student.reporting_periods r JOIN labassist_student.projects p ON p.term_id=r.term_id WHERE p.id=${project}::uuid ORDER BY r.week_number`;
  }
  async documents(actor: Actor, project: string, document: string | null = null) {
    const rows = await this.db.$queryRaw<
      { document: WeeklyDocument }[]
    >`SELECT jsonb_build_object('id',d.id,'periodId',d.period_id,'state',d.state,'revision',d.revision,'draft',CASE WHEN ${actor.role}='STUDENT' THEN d.draft_content ELSE NULL END,'submissions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'versionId',s.version_id,'state',s.state,'submittedAt',s.submitted_at,'isLate',s.is_late,'firstViewedAt',s.first_viewed_at) ORDER BY s.submitted_at DESC,s.id) FROM labassist_student.report_submissions s WHERE s.document_id=d.id AND (${actor.role}='STUDENT' OR s.state<>'WITHDRAWN')),'[]'::jsonb)) AS document FROM labassist_student.report_documents d WHERE d.project_id=${project}::uuid AND d.kind='WEEKLY' AND d.deleted_at IS NULL AND (${document}::uuid IS NULL OR d.id=${document}::uuid) AND (${actor.role}='STUDENT' OR EXISTS(SELECT 1 FROM labassist_student.report_submissions s WHERE s.document_id=d.id AND s.state<>'WITHDRAWN')) ORDER BY d.created_at,d.id`;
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
  ) {
    return this.mutate(actor, project, async (tx) => {
      await tx.$queryRaw`SELECT labassist_student.save_report_draft(${actor.id}::uuid,${document}::uuid,${revision}::int,${JSON.stringify(content)}::jsonb)`;
    });
  }
  submit(
    actor: Actor,
    project: string,
    document: string,
    revision: number,
    key: string,
    note: string,
  ) {
    return this.mutate(actor, project, async (tx) => {
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.submit_report(${actor.id}::uuid,${document}::uuid,${revision}::int,${key}::uuid,${note}) AS id`;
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
      >`SELECT id,body,decision,revision,created_by AS "createdBy",created_at AS "createdAt" FROM labassist_student.report_feedback WHERE submission_id=${submission}::uuid ORDER BY created_at,id`;
      return { ...info, content: row.content, feedback };
    });
  }
  revise(actor: Actor, project: string, submission: string, revision: number, withdraw: boolean) {
    return this.mutate(actor, project, async (tx) => {
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.revise_weekly_report(${actor.id}::uuid,${submission}::uuid,${revision}::int,${withdraw},false) AS id`;
      return row;
    });
  }
  async review(actor: Actor, submission: string, key: string, body: string, decision: string) {
    const [row] = await this.db.$queryRaw<
      { id: string }[]
    >`SELECT labassist_student.add_report_feedback(${actor.id}::uuid,${submission}::uuid,${key}::uuid,'REVIEW',${body},${decision}) AS id`;
    return row;
  }
}
