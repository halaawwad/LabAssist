import { Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor } from "../common/security/identity";
import { Database } from "../database/database.service";

@Injectable()
export class NotificationsService {
  constructor(private readonly db: Database) {}

  list(actor: Actor) {
    return this.db.$queryRaw<{ id: string; kind: string; body: string | null; category: string | null; title: string | null; priority: string | null; createdAt: Date; readAt: Date | null; meetingId: string | null; meetingRequestId: string | null; data: Record<string, unknown> }[]>`
      SELECT e.id,e.kind,COALESCE(r.body,NULLIF(COALESCE(edit.body,m.body),''),meeting.title,request.title,CASE WHEN e.component_generation_job_id IS NOT NULL OR e.learning_workspace_id IS NOT NULL THEN e.data->>'message' END) AS body,r.category,r.title,r.priority,e.created_at AS "createdAt",i.read_at AS "readAt",
      e.meeting_id AS "meetingId",e.meeting_request_id AS "meetingRequestId",CASE WHEN e.meeting_id IS NOT NULL OR e.meeting_request_id IS NOT NULL OR e.component_generation_job_id IS NOT NULL OR e.learning_workspace_id IS NOT NULL THEN e.data ELSE '{}'::jsonb END AS data
      FROM labassist_student.notification_inbox i
      JOIN labassist_student.notification_events e ON e.id=i.event_id
      LEFT JOIN labassist_student.workshop_records r ON r.id=e.workshop_record_id
      LEFT JOIN labassist_student.chat_messages m ON m.id=e.message_id
      LEFT JOIN LATERAL (SELECT body FROM labassist_student.chat_message_edits WHERE message_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1) edit ON true
      LEFT JOIN labassist_student.meetings meeting ON meeting.id=e.meeting_id
      LEFT JOIN labassist_student.meeting_requests request ON request.id=e.meeting_request_id
      WHERE i.recipient_id=${actor.id}::uuid AND i.dismissed_at IS NULL
      AND (e.message_id IS NULL OR EXISTS(SELECT 1 FROM labassist_student.chat_messages m WHERE m.id=e.message_id AND labassist_student.communication_active_member(${actor.id}::uuid,m.conversation_id) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=m.id)))
      AND (e.meeting_id IS NULL OR labassist_student.meeting_access(${actor.id}::uuid,e.meeting_id))
      AND (e.meeting_request_id IS NULL OR labassist_student.meeting_request_access(${actor.id}::uuid,e.meeting_request_id))
      AND (e.submission_id IS NULL OR EXISTS(SELECT 1 FROM labassist_student.report_submissions s JOIN labassist_student.report_documents d ON d.id=s.document_id WHERE s.id=e.submission_id AND labassist_student.project_supervisor(${actor.id}::uuid,d.project_id)))
      AND (e.feedback_id IS NULL OR EXISTS(SELECT 1 FROM labassist_student.report_feedback f JOIN labassist_student.report_submissions s ON s.id=f.submission_id JOIN labassist_student.report_documents d ON d.id=s.document_id WHERE f.id=e.feedback_id AND labassist_student.team_member(${actor.id}::uuid,d.project_id)))
      AND (e.document_id IS NULL OR EXISTS(SELECT 1 FROM labassist_student.report_documents d WHERE d.id=e.document_id AND labassist_student.team_member(${actor.id}::uuid,d.project_id)))
      AND (e.workshop_record_id IS NULL OR labassist_student.workshop_record_access(${actor.id}::uuid,e.workshop_record_id))
      AND (e.component_generation_job_id IS NULL OR EXISTS(SELECT 1 FROM labassist_student.component_generation_job_requesters g WHERE g.job_id=e.component_generation_job_id AND g.account_id=${actor.id}::uuid))
      AND (e.learning_workspace_id IS NULL OR EXISTS(SELECT 1 FROM labassist_student.learning_workspaces lw WHERE lw.id=e.learning_workspace_id AND labassist_student.team_member(${actor.id}::uuid,lw.project_id)))
      ORDER BY e.created_at DESC,e.id DESC`;
  }

  async markRead(actor: Actor, id: string) {
    const rows = await this.db.$queryRaw<{ id: string }[]>`UPDATE labassist_student.notification_inbox SET read_at=COALESCE(read_at,clock_timestamp()) WHERE recipient_id=${actor.id}::uuid AND event_id=${id}::uuid AND dismissed_at IS NULL RETURNING event_id AS id`;
    if (!rows.length) throw new NotFoundException("Notification not found.");
    await this.db.$executeRaw`UPDATE labassist_student.workshop_record_recipients SET read_at=COALESCE(read_at,clock_timestamp()) WHERE account_id=${actor.id}::uuid AND record_id IN (SELECT workshop_record_id FROM labassist_student.notification_events WHERE id=${id}::uuid)`;
    return { id };
  }

  async markAllRead(actor: Actor) {
    const count = await this.db.$executeRaw`UPDATE labassist_student.notification_inbox SET read_at=clock_timestamp() WHERE recipient_id=${actor.id}::uuid AND read_at IS NULL AND dismissed_at IS NULL`;
    await this.db.$executeRaw`UPDATE labassist_student.workshop_record_recipients SET read_at=COALESCE(read_at,clock_timestamp()) WHERE account_id=${actor.id}::uuid AND record_id IN (SELECT e.workshop_record_id FROM labassist_student.notification_events e JOIN labassist_student.notification_inbox i ON i.event_id=e.id WHERE i.recipient_id=${actor.id}::uuid AND i.read_at IS NOT NULL AND i.dismissed_at IS NULL)`;
    return { count };
  }
}

@Controller("notifications")
@UseGuards(SessionGuard)
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}
  @Get() list(@Req() req: { actor: Actor }) { return this.service.list(req.actor); }
  @Post("read-all") readAll(@Req() req: { actor: Actor }) { return this.service.markAllRead(req.actor); }
  @Post(":id/read") read(@Req() req: { actor: Actor }, @Param("id", ParseUUIDPipe) id: string) { return this.service.markRead(req.actor, id); }
}

@Module({ imports: [AuthModule], controllers: [NotificationsController], providers: [NotificationsService] })
export class NotificationsModule {}
