import { Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
class OpenDto { @IsUUID() projectId!: string; @IsUUID() studentId!: string; }
class SendDto { @IsUUID() requestId!: string; @IsString() @MinLength(1) @MaxLength(5000) body!: string; }
@Injectable()
export class MessagesService {
  constructor(private readonly db: Database) {}
  private role(actor: Actor) { if (actor.role !== Role.STUDENT && actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException("Messaging access denied."); }
  async openReminder(actor: Actor, dto: OpenDto) {
    if (actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException("Workshop manager required.");
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM labassist_student.workshop_handovers WHERE project_id=${dto.projectId}::uuid AND fixed_kit FOR UPDATE`;
      const eligible = await tx.$queryRaw<{ name: string }[]>`SELECT i.name FROM labassist_student.workshop_handovers h
        JOIN labassist_student.workshop_handover_items i ON i.handover_id=h.id AND i.returned_at IS NULL
        JOIN labassist_student.project_students m ON m.project_id=h.project_id AND m.student_id=${dto.studentId}::uuid
        JOIN labassist_student.accounts s ON s.id=m.student_id AND s.role='STUDENT' AND s.status='ACTIVE'
        WHERE h.fixed_kit AND h.project_id=${dto.projectId}::uuid ORDER BY i.name`;
      if (!eligible.length) throw new NotFoundException("No outstanding equipment or eligible student.");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(least(${actor.id}::uuid,${dto.studentId}::uuid)::text || greatest(${actor.id}::uuid,${dto.studentId}::uuid)::text,0))`;
      const rows = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.conversations(kind,peer_low,peer_high,created_by)
        VALUES('DIRECT',least(${actor.id}::uuid,${dto.studentId}::uuid),greatest(${actor.id}::uuid,${dto.studentId}::uuid),${actor.id}::uuid)
        ON CONFLICT(peer_low,peer_high) DO UPDATE SET peer_low=excluded.peer_low RETURNING id`;
      await tx.$executeRaw`INSERT INTO labassist_student.conversation_members(conversation_id,account_id) VALUES(${rows[0].id}::uuid,${actor.id}::uuid),(${rows[0].id}::uuid,${dto.studentId}::uuid) ON CONFLICT DO NOTHING`;
      return { id: rows[0].id, outstanding: eligible.map(x => x.name) };
    });
  }
  list(actor: Actor) {
    this.role(actor);
    return this.db.$queryRaw`SELECT c.id,peer.id AS "peerId",peer.full_name AS "peerName",peer.role AS "peerRole",
      (SELECT CASE WHEN d.message_id IS NOT NULL THEN 'Message deleted' ELSE COALESCE(e.body,x.body) END FROM labassist_student.chat_messages x
        LEFT JOIN labassist_student.chat_message_deletions d ON d.message_id=x.id
        LEFT JOIN LATERAL (SELECT body FROM labassist_student.chat_message_edits WHERE message_id=x.id ORDER BY created_at DESC,id DESC LIMIT 1) e ON true
        WHERE x.conversation_id=c.id AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=x.id AND h.account_id=${actor.id}::uuid) ORDER BY x.sequence DESC LIMIT 1) AS "lastMessage",
      (SELECT count(*)::int FROM labassist_student.chat_messages x WHERE x.conversation_id=c.id AND x.sender_id<>${actor.id}::uuid AND x.sequence>m.last_read_sequence AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=x.id AND h.account_id=${actor.id}::uuid) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=x.id)) AS unread
      FROM labassist_student.conversations c JOIN labassist_student.conversation_members m ON m.conversation_id=c.id AND m.account_id=${actor.id}::uuid AND m.active
      JOIN labassist_student.accounts peer ON peer.id=CASE WHEN c.peer_low=${actor.id}::uuid THEN c.peer_high ELSE c.peer_low END
      WHERE c.kind='DIRECT' AND labassist_student.communication_active_member(${actor.id}::uuid,c.id)
      ORDER BY (SELECT max(x.sequence) FROM labassist_student.chat_messages x WHERE x.conversation_id=c.id) DESC NULLS LAST,c.created_at DESC`;
  }
  async read(actor: Actor, id: string) {
    this.role(actor);
    return this.db.$transaction(async tx => {
      const allowed = await tx.$queryRaw<{ ok: boolean }[]>`SELECT labassist_student.communication_active_member(${actor.id}::uuid,${id}::uuid) AND EXISTS(SELECT 1 FROM labassist_student.conversations WHERE id=${id}::uuid AND kind='DIRECT') AS ok`;
      if (!allowed[0]?.ok) throw new NotFoundException("Conversation not found.");
      const messages = await tx.$queryRaw`SELECT m.id,m.sender_id AS "senderId",(m.sender_id=${actor.id}::uuid) AS mine,CASE WHEN d.message_id IS NOT NULL THEN NULL ELSE COALESCE(e.body,m.body) END AS body,(d.message_id IS NOT NULL) AS "deletedForEveryone",(e.id IS NOT NULL) AS edited,(m.forward_from IS NOT NULL) AS forwarded,
        CASE WHEN d.message_id IS NULL THEN COALESCE((SELECT json_agg(json_build_object('fileId',f.file_id,'name',f.original_name,'mimeType',f.mime_type)) FROM labassist_student.chat_message_files f WHERE f.message_id=m.id),'[]'::json) ELSE '[]'::json END AS attachments,m.created_at AS "createdAt" FROM labassist_student.chat_messages m
        LEFT JOIN labassist_student.chat_message_deletions d ON d.message_id=m.id
        LEFT JOIN LATERAL (SELECT id,body FROM labassist_student.chat_message_edits WHERE message_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1) e ON true
        WHERE m.conversation_id=${id}::uuid AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid) ORDER BY m.sequence`;
      await tx.$executeRaw`UPDATE labassist_student.conversation_members SET last_read_sequence=GREATEST(last_read_sequence,COALESCE((SELECT max(sequence) FROM labassist_student.chat_messages WHERE conversation_id=${id}::uuid),0)) WHERE conversation_id=${id}::uuid AND account_id=${actor.id}::uuid AND active`;
      await tx.$executeRaw`UPDATE labassist_student.notification_inbox i SET read_at=COALESCE(i.read_at,clock_timestamp()) FROM labassist_student.notification_events e JOIN labassist_student.chat_messages m ON m.id=e.message_id WHERE i.event_id=e.id AND i.recipient_id=${actor.id}::uuid AND m.conversation_id=${id}::uuid`;
      return messages;
    });
  }
  async send(actor: Actor, id: string, dto: SendDto) {
    this.role(actor);
    if (!dto.body.trim()) throw new ForbiddenException("Message required.");
    const allowed = await this.db.$queryRaw<{ ok: boolean }[]>`SELECT labassist_student.conversation_writable(${actor.id}::uuid,${id}::uuid) AS ok`;
    if (!allowed[0]?.ok) throw new NotFoundException("Conversation not found.");
    const result = await this.db.$queryRaw<{ id: string }[]>`SELECT labassist_student.send_chat_message(${actor.id}::uuid,${id}::uuid,${dto.requestId}::uuid,${dto.body.trim()}) AS id`;
    return result[0];
  }
}
@Controller('messages') @UseGuards(SessionGuard)
export class MessagesController {
  constructor(private readonly service: MessagesService) {}
  @Get('request-id') requestId(@Req() r: { actor: Actor }) { if (r.actor.role !== Role.STUDENT && r.actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException('Messaging access denied.'); return { id: randomUUID() }; }
  @Get() list(@Req() r: { actor: Actor }) { return this.service.list(r.actor); }
  @Post('equipment-reminder') reminder(@Req() r: { actor: Actor }, @Body() d: OpenDto) { return this.service.openReminder(r.actor,d); }
  @Get(':id') read(@Req() r: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.service.read(r.actor,id); }
  @Post(':id') send(@Req() r: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() d: SendDto) { return this.service.send(r.actor,id,d); }
}
@Module({ imports: [AuthModule], providers: [MessagesService], controllers: [MessagesController] }) export class MessagesModule {}
