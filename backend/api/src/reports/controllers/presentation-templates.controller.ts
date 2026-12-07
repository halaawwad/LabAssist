import {
  Controller,
  Patch,
  Body,
  BadRequestException,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { SessionGuard } from "../../auth/guards/session.guard";
import { Database } from "../../database/database.service";
import { Actor, Role } from "../../common/security/identity";
import { completedTemplate } from "../services/presentation-template";
// Explicit student consent exposes only a sanitised design, including the current uploaded draft.
// Membership remains required to change consent; draft report text is never listed or served.
export const eligible = `FROM (
 SELECT DISTINCT ON (project_id) * FROM (
  SELECT s.project_id,s.page_count,s.sha256,s.mime_type,s.content,0 AS priority FROM labassist_student.project_source_documents s WHERE s.kind='PRESENTATION'
  UNION ALL
  SELECT i.project_id,i.page_count,i.sha256,i.mime_type,i.content,CASE WHEN d.draft_content->>'importedSourceId'=i.id::text THEN 2 ELSE 1 END AS priority FROM labassist_student.report_imports i
   JOIN labassist_student.report_documents d ON d.project_id=i.project_id AND d.kind='PRESENTATION' AND d.deleted_at IS NULL
   WHERE i.kind='PRESENTATION' AND (
     d.draft_content->>'importedSourceId'=i.id::text
     OR EXISTS(SELECT 1 FROM labassist_student.report_submissions sub JOIN labassist_student.report_versions v ON v.id=sub.version_id
       WHERE sub.document_id=d.id AND sub.state='SUBMITTED' AND v.content->>'importedSourceId'=i.id::text
       AND (SELECT f.decision FROM labassist_student.report_feedback f WHERE f.submission_id=sub.id AND f.kind='REVIEW' ORDER BY f.created_at DESC,f.id DESC LIMIT 1)='APPROVED')
   )
  UNION ALL
  SELECT i.project_id,i.page_count,i.sha256,i.mime_type,i.content,3 AS priority
  FROM labassist_student.project_template_permissions permission
  JOIN labassist_student.report_imports i ON i.id=permission.shared_import_id AND i.project_id=permission.project_id AND i.kind='PRESENTATION'
  WHERE permission.allowed
 ) sources ORDER BY project_id,priority DESC,sha256
) s JOIN labassist_student.projects p ON p.id=s.project_id JOIN labassist_student.project_template_permissions permission ON permission.project_id=p.id AND permission.allowed WHERE s.mime_type='application/vnd.openxmlformats-officedocument.presentationml.presentation'`;
@Controller("report-templates/presentations")
@UseGuards(SessionGuard)
export class PresentationTemplatesController {
  constructor(private db: Database) {}
  private access(actor: Actor) {
    if (![Role.STUDENT, Role.SUPERVISOR].includes(actor.role as Role))
      throw new ForbiddenException("A student or supervisor session is required.");
  }
  private async member(actor: Actor, id: string) {
    if (actor.role !== Role.STUDENT)
      throw new ForbiddenException("Only project students can choose design sharing.");
    const [row] = await this.db.$queryRawUnsafe<any[]>(
      "SELECT 1 FROM labassist_student.project_students WHERE project_id=$1::uuid AND student_id=$2::uuid AND left_at IS NULL",
      id,
      actor.id,
    );
    if (!row) throw new NotFoundException("Project not found.");
  }
  @Get("permission/:id") async permission(
    @Req() req: { actor: Actor },
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    await this.member(req.actor, id);
    const [row] = await this.db.$queryRawUnsafe<any[]>(
      "SELECT allowed FROM labassist_student.project_template_permissions WHERE project_id=$1::uuid",
      id,
    );
    return { allowed: row?.allowed ?? false };
  }
  @Patch("permission/:id") async consent(
    @Req() req: { actor: Actor },
    @Param("id", ParseUUIDPipe) id: string,
    @Body("allowed") allowed: unknown,
  ) {
    await this.member(req.actor, id);
    if (typeof allowed !== "boolean")
      throw new BadRequestException("Choose whether to share your design.");
    await this.db.$executeRawUnsafe(
      `INSERT INTO labassist_student.project_template_permissions(project_id,allowed,consented_by,shared_import_id)
       VALUES($1::uuid,$2,$3::uuid,CASE WHEN $2 THEN (
         SELECT i.id FROM labassist_student.report_documents d JOIN labassist_student.report_imports i
          ON i.id::text=d.draft_content->>'importedSourceId' AND i.project_id=d.project_id AND i.kind='PRESENTATION'
         WHERE d.project_id=$1::uuid AND d.kind='PRESENTATION' AND d.deleted_at IS NULL
         AND i.mime_type='application/vnd.openxmlformats-officedocument.presentationml.presentation'
       ) ELSE NULL END)
       ON CONFLICT(project_id) DO UPDATE SET allowed=EXCLUDED.allowed,consented_by=EXCLUDED.consented_by,
       shared_import_id=COALESCE(EXCLUDED.shared_import_id,labassist_student.project_template_permissions.shared_import_id),updated_at=now()`,
      id,
      allowed,
      req.actor.id,
    );
    return { allowed };
  }
  @Get() async list(@Req() req: { actor: Actor }) {
    this.access(req.actor);
    return this.db.$queryRawUnsafe(
      `SELECT p.id,p.name,s.page_count AS slides,s.sha256 ${eligible} ORDER BY p.name,p.id`,
    );
  }
  @Get(":id") async design(@Req() req: { actor: Actor }, @Param("id", ParseUUIDPipe) id: string) {
    this.access(req.actor);
    const [row] = await this.db.$queryRawUnsafe<any[]>(
      `SELECT p.id,p.name,s.content,s.sha256 ${eligible} AND p.id=$1::uuid`,
      id,
    );
    if (!row) throw new NotFoundException("Shared project template not found.");
    // Never return the source package. Only generated, blank design geometry is shared.
    try {
      return {
        id: row.id,
        name: row.name,
        fileName: "Project-template.pptx",
        ...completedTemplate(row.content),
      };
    } catch {
      throw new BadRequestException(
        "This uploaded file cannot be used as a presentation template.",
      );
    }
  }
}
