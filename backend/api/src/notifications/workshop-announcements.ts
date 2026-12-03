import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, Post, Req, UseGuards } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";

export class AnnouncementDto {
  @IsUUID() requestId!: string;
  @IsUUID() termId!: string;
  @IsIn(["STUDENTS", "STUDENTS_AND_SUPERVISORS", "GROUP"]) audience!: "STUDENTS" | "STUDENTS_AND_SUPERVISORS" | "GROUP";
  @IsOptional() @IsUUID() groupId?: string;
  @IsString() @MinLength(1) @MaxLength(150) title!: string;
  @IsString() @MinLength(1) @MaxLength(5000) message!: string;
  @IsIn(["URGENT", "IMPORTANT", "NORMAL"]) priority!: "URGENT" | "IMPORTANT" | "NORMAL";
}

@Injectable()
export class WorkshopAnnouncementsService {
  constructor(private readonly db: Database) {}
  private manager(actor: Actor) {
    if (actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException("Workshop manager required.");
  }
  requestId(actor: Actor) { this.manager(actor); return { id: randomUUID() }; }
  async groups(actor: Actor) {
    this.manager(actor);
    return this.db.$queryRaw`SELECT p.id,p.name,p.project_number AS "projectNumber",t.id AS "termId",t.name AS "termName"
      FROM labassist_student.workshop_table_assignments a
      JOIN labassist_student.projects p ON p.id=a.project_id
      JOIN labassist_student.academic_terms t ON t.id=a.term_id
      WHERE a.released_at IS NULL AND t.starts_on <= (clock_timestamp() AT TIME ZONE t.timezone)::date
        AND (t.ends_on IS NULL OR t.ends_on >= (clock_timestamp() AT TIME ZONE t.timezone)::date)
        AND EXISTS(SELECT 1 FROM labassist_student.project_students s JOIN labassist_student.accounts u ON u.id=s.student_id
          WHERE s.project_id=p.id AND s.left_at IS NULL AND u.status IN ('ACTIVE','PENDING_ACTIVATION'))
      ORDER BY t.starts_on DESC,p.name,p.id`;
  }
  async send(actor: Actor, input: AnnouncementDto) {
    this.manager(actor);
    const title = input.title.trim(), message = input.message.trim();
    if (!title || !message || (input.audience === "GROUP") !== !!input.groupId)
      throw new BadRequestException("Title, message and valid audience are required.");
    return this.db.$transaction(async tx => {
      const key = `announcement:${input.requestId}`;
      const hash = createHash("sha256").update(JSON.stringify([actor.id, input.termId, input.audience, input.groupId ?? null, title, message, input.priority])).digest("hex");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`;
      const existing = await tx.$queryRaw<{ id: string; hash: string | null; recipients: number }[]>`SELECT r.id,r.announcement_payload_hash AS hash,
        (SELECT count(*)::int FROM labassist_student.workshop_record_recipients i WHERE i.record_id=r.id) AS recipients
        FROM labassist_student.workshop_records r WHERE r.seed_key=${key}`;
      if (existing.length) {
        if (existing[0].hash !== hash) throw new ConflictException("Announcement request was already used with different details.");
        return { id: existing[0].id, recipientCount: existing[0].recipients };
      }
      // Share the allocation lock so the eligible group set cannot change while sending.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(25102702)`;
      const assignments = await tx.$queryRaw<{ project_id: string }[]>`SELECT a.project_id
        FROM labassist_student.workshop_table_assignments a JOIN labassist_student.academic_terms t ON t.id=a.term_id
        WHERE a.term_id=${input.termId}::uuid AND a.released_at IS NULL
          AND (${input.groupId ?? null}::uuid IS NULL OR a.project_id=${input.groupId ?? null}::uuid)
          AND t.starts_on <= (clock_timestamp() AT TIME ZONE t.timezone)::date
          AND (t.ends_on IS NULL OR t.ends_on >= (clock_timestamp() AT TIME ZONE t.timezone)::date)
        ORDER BY a.project_id FOR SHARE OF a`;
      if (!assignments.length) throw new BadRequestException("No eligible recipients for this term.");
      const recipients = await tx.$queryRaw<{ id: string }[]>`SELECT DISTINCT recipient.id FROM (
        SELECT s.student_id AS id FROM labassist_student.project_students s
        JOIN labassist_student.workshop_table_assignments a ON a.project_id=s.project_id
        JOIN labassist_student.accounts u ON u.id=s.student_id
        WHERE a.term_id=${input.termId}::uuid AND a.released_at IS NULL AND s.left_at IS NULL
          AND (${input.groupId ?? null}::uuid IS NULL OR a.project_id=${input.groupId ?? null}::uuid)
          AND u.status IN ('ACTIVE','PENDING_ACTIVATION')
        UNION ALL
        SELECT s.supervisor_id FROM labassist_student.project_students s
        JOIN labassist_student.workshop_table_assignments a ON a.project_id=s.project_id
        JOIN labassist_student.accounts student ON student.id=s.student_id
        JOIN labassist_student.accounts supervisor ON supervisor.id=s.supervisor_id
        WHERE ${input.audience}='STUDENTS_AND_SUPERVISORS' AND a.term_id=${input.termId}::uuid
          AND a.released_at IS NULL AND s.left_at IS NULL AND student.status IN ('ACTIVE','PENDING_ACTIVATION')
          AND supervisor.role='SUPERVISOR' AND supervisor.status='ACTIVE'
      ) recipient WHERE recipient.id IS NOT NULL ORDER BY recipient.id`;
      if (!recipients.length) throw new BadRequestException("No eligible recipients for this term.");
      const [record] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.workshop_records
        (seed_key,term_id,kind,category,title,body,priority,announcement_payload_hash,created_by,updated_by)
        VALUES(${key},${input.termId}::uuid,'NOTICE','announcement',${title},${message},${input.priority},${hash},${actor.id}::uuid,${actor.id}::uuid) RETURNING id`;
      for (const recipient of recipients) await tx.$executeRaw`INSERT INTO labassist_student.workshop_record_recipients(record_id,account_id) VALUES(${record.id}::uuid,${recipient.id}::uuid)`;
      return { id: record.id, recipientCount: recipients.length };
    });
  }
}

@Controller("workshop-announcements")
@UseGuards(SessionGuard)
export class WorkshopAnnouncementsController {
  constructor(private readonly service: WorkshopAnnouncementsService) {}
  @Get("groups") groups(@Req() req: { actor: Actor }) { return this.service.groups(req.actor); }
  @Get("request-id") requestId(@Req() req: { actor: Actor }) { return this.service.requestId(req.actor); }
  @Post() send(@Req() req: { actor: Actor }, @Body() body: AnnouncementDto) { return this.service.send(req.actor, body); }
}

@Module({ imports: [AuthModule], controllers: [WorkshopAnnouncementsController], providers: [WorkshopAnnouncementsService] })
export class WorkshopAnnouncementsModule {}
