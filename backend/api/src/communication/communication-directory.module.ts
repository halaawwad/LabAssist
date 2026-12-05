import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { AuthModule } from '../auth/auth.module';
import { SessionGuard } from '../auth/guards/session.guard';
import { Actor } from '../common/security/identity';
import { Database } from '../database/database.service';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';

const filters = ['all', 'students', 'supervisors', 'staff', 'my-students', 'my-supervisors'] as const;
class UserSearchQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(filters) filter?: typeof filters[number];
}
class DirectQuery { @IsUUID() peerId!: string; }
class DirectMessage { @IsUUID() requestId!: string; @IsString() @Matches(/\S/u) @MaxLength(4000) body!: string; }
class HistoryQuery { @IsOptional() @Matches(/^[1-9]\d{0,18}$/) before?: string; }
class GroupInput { @IsString() @Matches(/\S/u) @MaxLength(220) name!: string; @IsArray() @ArrayMaxSize(100) @ArrayUnique() @IsUUID('all', { each: true }) members!: string[]; }
class GroupName { @IsString() @Matches(/\S/u) @MaxLength(220) name!: string; }
class MemberInput { @IsUUID() accountId!: string; }
class ReadInput { @IsUUID() messageId!: string; }
@Injectable()
export class CommunicationDirectoryService {
  constructor(private readonly db: Database) {}
  async openSelf(actor: Actor) {
    const rows = await this.db.$queryRaw<{id:string}[]>`SELECT labassist_student.open_self_conversation(${actor.id}::uuid) AS id`;
    return rows[0];
  }
  async openDirect(actor: Actor, peerId: string) {
    if (actor.id === peerId) throw new NotFoundException('Active recipient required.');
    return this.db.$transaction(async tx => {
      const participants = await tx.$queryRaw<{id: string}[]>`SELECT id FROM labassist_student.accounts
        WHERE id IN (${actor.id}::uuid,${peerId}::uuid) AND status='ACTIVE' ORDER BY id FOR UPDATE`;
      if (participants.length !== 2) throw new NotFoundException('Active recipient required.');
      const [conversation] = await tx.$queryRaw<{id: string}[]>`INSERT INTO labassist_student.conversations(kind,peer_low,peer_high,created_by)
        VALUES('DIRECT',least(${actor.id}::uuid,${peerId}::uuid),greatest(${actor.id}::uuid,${peerId}::uuid),${actor.id}::uuid)
        ON CONFLICT(peer_low,peer_high) DO UPDATE SET peer_low=excluded.peer_low RETURNING id`;
      await tx.$executeRaw`INSERT INTO labassist_student.conversation_members(conversation_id,account_id)
        VALUES(${conversation.id}::uuid,${actor.id}::uuid),(${conversation.id}::uuid,${peerId}::uuid)
        ON CONFLICT(conversation_id,account_id) DO UPDATE SET active=true WHERE NOT labassist_student.conversation_members.active`;
      return conversation;
    });
  }
  async sendDirect(actor: Actor, id: string, input: DirectMessage) {
    return this.db.$transaction(async tx => {
      const rows = await tx.$queryRaw<{id: string}[]>`SELECT id FROM labassist_student.conversations
        WHERE id=${id}::uuid AND kind IN ('DIRECT','SELF') AND labassist_student.communication_active_member(${actor.id}::uuid,id) FOR UPDATE`;
      if (!rows.length) throw new NotFoundException('Conversation not found.');
      const result = await tx.$queryRaw<{id: string}[]>`SELECT labassist_student.send_chat_message(${actor.id}::uuid,${id}::uuid,${input.requestId}::uuid,${input.body}) AS id`;
      return result[0];
    });
  }
  async readDirect(actor: Actor, id: string, before?: string, kind: 'DIRECT' | 'GROUP' | 'PROJECT' = 'DIRECT') {
    if (before && BigInt(before) > 9223372036854775807n) throw new BadRequestException('Invalid history cursor.');
    const allowed = await this.db.$queryRaw<{ok: boolean}[]>`SELECT EXISTS(SELECT 1 FROM labassist_student.conversations
      WHERE id=${id}::uuid AND (kind=${kind} OR (${kind}='DIRECT' AND kind='SELF')) AND labassist_student.communication_history_access(${actor.id}::uuid,id)) AS ok`;
    if (!allowed[0]?.ok) throw new NotFoundException('Conversation not found.');
    return this.db.$queryRaw`SELECT m.id,m.sender_id AS "senderId",m.sequence::text AS sequence,m.created_at AS "createdAt",
      CASE WHEN d.message_id IS NOT NULL THEN NULL ELSE COALESCE(e.body,m.body) END AS body,
      (d.message_id IS NOT NULL) AS "deletedForEveryone", (e.id IS NOT NULL) AS edited,
      (m.forward_from IS NOT NULL) AS forwarded,
      (d.message_id IS NULL AND EXISTS(SELECT 1 FROM labassist_student.chat_message_stars s WHERE s.message_id=m.id AND s.account_id=${actor.id}::uuid)) AS starred,
      CASE WHEN d.message_id IS NULL AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.reply_to AND h.account_id=${actor.id}::uuid) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions rd WHERE rd.message_id=m.reply_to) THEN m.reply_to END AS "replyToId",
      CASE WHEN d.message_id IS NULL THEN COALESCE((SELECT json_agg(json_build_object('accountId',r.account_id,'reaction',r.reaction)) FROM labassist_student.chat_message_reactions r WHERE r.message_id=m.id),'[]'::json) ELSE '[]'::json END AS reactions,
      CASE WHEN d.message_id IS NULL THEN COALESCE((SELECT json_agg(json_build_object('fileId',f.file_id,'kind',f.attachment_kind,'name',f.original_name,'mimeType',f.mime_type,'durationMs',f.duration_ms)) FROM labassist_student.chat_message_files f WHERE f.message_id=m.id),'[]'::json) ELSE '[]'::json END AS attachments,
      COALESCE((SELECT json_agg(cm.account_id) FROM labassist_student.conversation_members cm WHERE cm.conversation_id=m.conversation_id AND cm.active AND cm.account_id<>m.sender_id AND cm.last_read_sequence>=m.sequence),'[]'::json) AS "readByAccountIds"
      FROM labassist_student.chat_messages m
      LEFT JOIN labassist_student.chat_message_deletions d ON d.message_id=m.id
      LEFT JOIN LATERAL (SELECT id,body FROM labassist_student.chat_message_edits WHERE message_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1) e ON true
      WHERE m.conversation_id=${id}::uuid AND NOT EXISTS (SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid)
      AND (${before ?? null}::bigint IS NULL OR m.sequence<${before ?? null}::bigint)
      AND labassist_student.communication_message_in_history(${actor.id}::uuid,m.conversation_id,m.sequence)
      ORDER BY m.sequence DESC LIMIT 50`;
  }
  async list(actor: Actor) {
    return this.db.$queryRaw`SELECT c.id,CASE WHEN c.kind='SELF' THEN 'DIRECT' ELSE c.kind END AS kind,c.name,peer.full_name AS "peerName",peer.role AS "peerRole",(cm.muted AND (cm.muted_until IS NULL OR cm.muted_until>now())) AS muted,cm.muted_until AS "mutedUntil",
      CASE WHEN c.kind='SELF' THEN c.owner_id WHEN c.kind='DIRECT' THEN CASE WHEN c.peer_low=${actor.id}::uuid THEN c.peer_high ELSE c.peer_low END END AS "peerId",
      COALESCE(latest.body,CASE WHEN latest.deleted THEN 'Message deleted' END) AS "lastMessage",latest.created_at AS "lastActivity",
      (SELECT count(*)::int FROM labassist_student.chat_messages x WHERE x.conversation_id=c.id AND x.sender_id<>${actor.id}::uuid AND x.sequence>cm.last_read_sequence
        AND labassist_student.communication_message_in_history(${actor.id}::uuid,c.id,x.sequence)
        AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=x.id AND h.account_id=${actor.id}::uuid)
        AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=x.id)) AS unread
      FROM labassist_student.conversation_members cm JOIN labassist_student.conversations c ON c.id=cm.conversation_id
      LEFT JOIN labassist_student.accounts peer ON peer.id=CASE WHEN c.kind='SELF' THEN c.owner_id WHEN c.kind='DIRECT' THEN CASE WHEN c.peer_low=${actor.id}::uuid THEN c.peer_high ELSE c.peer_low END END
      LEFT JOIN LATERAL (SELECT x.created_at,x.sequence,CASE WHEN d.message_id IS NULL THEN COALESCE(e.body,x.body) END AS body,(d.message_id IS NOT NULL) AS deleted
       FROM labassist_student.chat_messages x LEFT JOIN labassist_student.chat_message_deletions d ON d.message_id=x.id
       LEFT JOIN LATERAL (SELECT body FROM labassist_student.chat_message_edits WHERE message_id=x.id ORDER BY created_at DESC,id DESC LIMIT 1) e ON true
       WHERE x.conversation_id=c.id AND labassist_student.communication_message_in_history(${actor.id}::uuid,c.id,x.sequence) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=x.id AND h.account_id=${actor.id}::uuid)
       ORDER BY x.sequence DESC LIMIT 1) latest ON true
      WHERE cm.account_id=${actor.id}::uuid AND c.kind IN ('DIRECT','GROUP','PROJECT','SELF') AND labassist_student.communication_history_access(${actor.id}::uuid,c.id)
      ORDER BY latest.sequence DESC NULLS LAST,c.created_at DESC,c.id`;
  }
  async markRead(actor: Actor, id: string, message: string) {
    return this.db.$transaction(async tx => {
    const result = await tx.$queryRaw<{sequence: string}[]>`UPDATE labassist_student.conversation_members cm
      SET last_read_sequence=greatest(cm.last_read_sequence,m.sequence),revision=cm.revision+1
      FROM labassist_student.chat_messages m JOIN labassist_student.conversations c ON c.id=m.conversation_id
      WHERE cm.conversation_id=${id}::uuid AND cm.account_id=${actor.id}::uuid AND m.id=${message}::uuid AND m.conversation_id=cm.conversation_id
       AND c.kind IN ('DIRECT','GROUP','PROJECT','SELF') AND labassist_student.communication_history_access(${actor.id}::uuid,cm.conversation_id)
       AND labassist_student.communication_message_in_history(${actor.id}::uuid,cm.conversation_id,m.sequence)
      RETURNING cm.last_read_sequence::text AS sequence`;
    if (!result.length) throw new NotFoundException('Message not found.');
    await tx.$executeRaw`UPDATE labassist_student.notification_inbox i SET read_at=COALESCE(i.read_at,now()) FROM labassist_student.notification_events e JOIN labassist_student.chat_messages m ON m.id=e.message_id WHERE i.event_id=e.id AND i.recipient_id=${actor.id}::uuid AND m.conversation_id=${id}::uuid AND m.sequence<=${result[0].sequence}::bigint`;
    return result[0];
    });
  }
  private async lockGroup(tx: Prisma.TransactionClient, actor: Actor, id: string) {
    const rows = await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.conversations WHERE id=${id}::uuid AND kind='GROUP' FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Group not found.');
    const member = await tx.$queryRaw<{ok:boolean}[]>`SELECT labassist_student.communication_active_member(${actor.id}::uuid,${id}::uuid) AS ok`;
    if (!member[0]?.ok) throw new NotFoundException('Group not found.');
  }
  async createGroup(actor: Actor, input: GroupInput) {
    return this.db.$transaction(async tx => {
      const ids = [...new Set([actor.id, ...input.members])];
      const active = await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.accounts WHERE id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))}) AND status='ACTIVE' ORDER BY id FOR UPDATE`;
      if (active.length !== ids.length) throw new NotFoundException('Active members required.');
      const [group] = await tx.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.conversations(kind,group_scope,name,created_by) VALUES('GROUP','MANUAL',${input.name.trim()},${actor.id}::uuid) RETURNING id`;
      for (const id of ids) await tx.$executeRaw`INSERT INTO labassist_student.conversation_members(conversation_id,account_id) VALUES(${group.id}::uuid,${id}::uuid)`;
      return group;
    });
  }
  async renameGroup(actor: Actor, id: string, name: string) {
    return this.db.$transaction(async tx => { await this.lockGroup(tx,actor,id); await tx.$executeRaw`UPDATE labassist_student.conversations SET name=${name.trim()} WHERE id=${id}::uuid`; return { id }; });
  }
  async groupMembers(actor: Actor, id: string) {
    return this.db.$transaction(async tx => {
      await this.lockGroup(tx,actor,id);
      return tx.$queryRaw`SELECT a.id,a.full_name AS "fullName",a.role,COALESCE(a.university_number,a.employee_number) AS "accountNumber"
        FROM labassist_student.conversation_members m JOIN labassist_student.accounts a ON a.id=m.account_id
        WHERE m.conversation_id=${id}::uuid AND m.active ORDER BY a.full_name,a.id`;
    });
  }
  async changeMember(actor: Actor, id: string, target: string, add: boolean) {
    return this.db.$transaction(async tx => {
      await this.lockGroup(tx,actor,id);
      if (add) {
        const accounts = await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.accounts WHERE id=${target}::uuid AND status='ACTIVE' FOR UPDATE`;
        if (!accounts.length) throw new NotFoundException('Active member required.');
        await tx.$executeRaw`INSERT INTO labassist_student.conversation_members(conversation_id,account_id) VALUES(${id}::uuid,${target}::uuid)
          ON CONFLICT(conversation_id,account_id) DO UPDATE SET active=true WHERE NOT labassist_student.conversation_members.active`;
      } else {
        const count = await tx.$executeRaw`UPDATE labassist_student.conversation_members SET active=false WHERE conversation_id=${id}::uuid AND account_id=${target}::uuid AND active`;
        if (!count) throw new NotFoundException('Member not found.');
      }
      return { id };
    });
  }
  async sendGroup(actor: Actor, id: string, input: DirectMessage) {
    return this.db.$transaction(async tx => {
      await this.lockGroup(tx,actor,id);
      const result = await tx.$queryRaw<{id:string}[]>`SELECT labassist_student.send_chat_message(${actor.id}::uuid,${id}::uuid,${input.requestId}::uuid,${input.body}) AS id`;
      return result[0];
    });
  }
  search(actor: Actor, query: UserSearchQuery) {
    const filter = query.filter ?? 'all';
    const term = (query.q ?? '').trim().replace(/[\\%_]/g, '\\$&');
    const pattern = `%${term}%`;
    return this.db.$queryRaw`SELECT a.id, a.full_name AS "fullName", a.role,
      COALESCE(a.university_number,a.employee_number) AS "accountNumber"
      FROM labassist_student.accounts a
      WHERE a.status='ACTIVE' AND a.id<>${actor.id}::uuid
        AND EXISTS (SELECT 1 FROM labassist_student.accounts me WHERE me.id=${actor.id}::uuid AND me.status='ACTIVE')
        AND (a.full_name ILIKE ${pattern} OR a.university_number ILIKE ${pattern} OR a.employee_number ILIKE ${pattern} OR a.id::text ILIKE ${pattern})
        AND CASE ${filter}
          WHEN 'students' THEN a.role='STUDENT'
          WHEN 'supervisors' THEN a.role='SUPERVISOR'
          WHEN 'staff' THEN a.role IN ('DEPARTMENT_HEAD','WORKSHOP_MANAGER')
          WHEN 'my-students' THEN a.role='STUDENT' AND EXISTS (
            SELECT 1 FROM labassist_student.project_students ps WHERE ps.student_id=a.id AND ps.supervisor_id=${actor.id}::uuid AND ps.left_at IS NULL)
          WHEN 'my-supervisors' THEN a.role='SUPERVISOR' AND EXISTS (
            SELECT 1 FROM labassist_student.project_students ps WHERE ps.student_id=${actor.id}::uuid AND ps.supervisor_id=a.id AND ps.left_at IS NULL)
          ELSE true END
      ORDER BY a.full_name,a.id LIMIT 50`;
  }
}
@Controller('communication/users')
@UseGuards(SessionGuard)
export class CommunicationDirectoryController {
  constructor(private readonly directory: CommunicationDirectoryService) {}
  @Get() search(@Req() req: { actor: Actor }, @Query() query: UserSearchQuery) {
    return this.directory.search(req.actor, query);
  }
}
@Controller('communication/direct')
@UseGuards(SessionGuard)
export class CommunicationDirectController {
  constructor(private readonly directory: CommunicationDirectoryService) {}
  @Post() open(@Req() req: { actor: Actor }, @Body() body: DirectQuery) {
    return this.directory.openDirect(req.actor, body.peerId);
  }
  @Post(':id/messages') send(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: DirectMessage) {
    return this.directory.sendDirect(req.actor, id, body);
  }
  @Get(':id/messages') read(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Query() q: HistoryQuery) {
    return this.directory.readDirect(req.actor, id, q.before);
  }
}
@Controller('communication') @UseGuards(SessionGuard)
export class CommunicationController {
  constructor(private readonly service: CommunicationDirectoryService) {}
  @Get('request-id') requestId() { return { id:randomUUID() }; }
  @Post('self') self(@Req() req: {actor:Actor}) { return this.service.openSelf(req.actor); }
  @Get('conversations') list(@Req() req: {actor:Actor}) { return this.service.list(req.actor); }
  @Get('unread') async unread(@Req() req: {actor:Actor}) { const rows = await this.service.list(req.actor) as { unread:number }[]; return { total: rows.reduce((n,r) => n+r.unread,0) }; }
  @Post('conversations/:id/read') read(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string, @Body() body:ReadInput) { return this.service.markRead(req.actor,id,body.messageId); }
  @Post('groups') create(@Req() req: {actor:Actor}, @Body() body:GroupInput) { return this.service.createGroup(req.actor,body); }
  @Patch('groups/:id') rename(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string, @Body() body:GroupName) { return this.service.renameGroup(req.actor,id,body.name); }
  @Post('groups/:id/members') add(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string, @Body() body:MemberInput) { return this.service.changeMember(req.actor,id,body.accountId,true); }
  @Get('groups/:id/members') members(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string) { return this.service.groupMembers(req.actor,id); }
  @Delete('groups/:id/members/:memberId') remove(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string, @Param('memberId',ParseUUIDPipe) member:string) { return this.service.changeMember(req.actor,id,member,false); }
  @Post('groups/:id/leave') leave(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string) { return this.service.changeMember(req.actor,id,req.actor.id,false); }
  @Post('groups/:id/messages') send(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string, @Body() body:DirectMessage) { return this.service.sendGroup(req.actor,id,body); }
  @Get('groups/:id/messages') history(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string, @Query() query:HistoryQuery) { return this.service.readDirect(req.actor,id,query.before,'GROUP'); }
  @Get('projects/:id/messages') projectHistory(@Req() req: {actor:Actor}, @Param('id',ParseUUIDPipe) id:string, @Query() query:HistoryQuery) { return this.service.readDirect(req.actor,id,query.before,'PROJECT'); }
}
@Module({ imports: [AuthModule], providers: [CommunicationDirectoryService], controllers: [CommunicationDirectoryController, CommunicationDirectController, CommunicationController] })
export class CommunicationDirectoryModule {}
