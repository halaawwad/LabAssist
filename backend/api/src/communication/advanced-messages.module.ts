import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { AuthModule } from '../auth/auth.module';
import { SessionGuard } from '../auth/guards/session.guard';
import { Actor } from '../common/security/identity';
import { Database } from '../database/database.service';
class TextDto { @IsString() @Matches(/\S/u) @MaxLength(4000) body!: string; }
class ReplyDto extends TextDto { @IsUUID() requestId!: string; @IsUUID() replyToId!: string; }
class ForwardDto { @IsUUID() requestId!: string; @IsUUID() sourceMessageId!: string; }
class ReactionDto { @IsString() @Matches(/\S/u) @MaxLength(64) reaction!: string; }
class MuteDto { @IsIn(['off','8h','1w','indefinite']) duration!: string; }
class SearchDto { @IsString() @Matches(/\S/u) @MaxLength(100) q!: string; @IsOptional() @Matches(/^[1-9]\d{0,18}$/) before?:string; }
@Injectable()
export class AdvancedMessagesService {
 constructor(private readonly db: Database) {}
 private async lock(tx: Prisma.TransactionClient, actor: Actor, thread: string) {
  const c=await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.conversations WHERE id=${thread}::uuid AND kind IN ('DIRECT','GROUP','SELF') FOR UPDATE`;
  const a=await tx.$queryRaw<{ok:boolean}[]>`SELECT labassist_student.communication_active_member(${actor.id}::uuid,${thread}::uuid) AS ok`;
  if (!c.length || !a[0]?.ok) throw new NotFoundException('Conversation not found.');
 }
 private async message(tx: Prisma.TransactionClient, actor: Actor, thread: string, id: string) {
  const rows=await tx.$queryRaw<{sender_id:string;body:string}[]>`SELECT m.sender_id,COALESCE(e.body,m.body) AS body FROM labassist_student.chat_messages m
   LEFT JOIN LATERAL (SELECT body FROM labassist_student.chat_message_edits WHERE message_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1) e ON true
   WHERE m.id=${id}::uuid AND m.conversation_id=${thread}::uuid AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid)
    AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=m.id)`;
  if(!rows.length) throw new NotFoundException('Message not found.'); return rows[0];
 }
 async star(actor:Actor,thread:string,id:string,star:boolean) { return this.db.$transaction(async tx=>{
  // Serialize membership changes and competing star operations on the conversation.
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.conversations WHERE id=${thread}::uuid FOR UPDATE`;
  if (!rows.length) throw new NotFoundException('Conversation not found.');
  const visible=await tx.$queryRaw<{id:string}[]>`SELECT m.id FROM labassist_student.chat_messages m WHERE m.id=${id}::uuid AND m.conversation_id=${thread}::uuid
   AND labassist_student.communication_message_in_history(${actor.id}::uuid,m.conversation_id,m.sequence)
   AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid)
   AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=m.id)`;
  if (!visible.length) throw new NotFoundException('Message not found.');
  if (star) await tx.$executeRaw`INSERT INTO labassist_student.chat_message_stars(message_id,account_id) VALUES(${id}::uuid,${actor.id}::uuid) ON CONFLICT DO NOTHING`;
  else await tx.$executeRaw`DELETE FROM labassist_student.chat_message_stars WHERE message_id=${id}::uuid AND account_id=${actor.id}::uuid`;
  return {id,starred:star};
 }); }
 async stars(actor:Actor) { return this.db.$queryRaw`SELECT m.id,m.conversation_id AS "conversationId",m.sender_id AS "senderId",m.created_at AS "createdAt",COALESCE(e.body,m.body) AS body
  FROM labassist_student.chat_message_stars s JOIN labassist_student.chat_messages m ON m.id=s.message_id
  LEFT JOIN LATERAL (SELECT body FROM labassist_student.chat_message_edits WHERE message_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1) e ON true
  WHERE s.account_id=${actor.id}::uuid AND labassist_student.communication_message_in_history(${actor.id}::uuid,m.conversation_id,m.sequence)
   AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid)
   AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=m.id)
  ORDER BY s.created_at DESC,m.id`; }
 async reply(actor: Actor, thread:string, dto:ReplyDto) { return this.db.$transaction(async tx=>{
  await this.lock(tx,actor,thread); await this.message(tx,actor,thread,dto.replyToId);
  const r=await tx.$queryRaw<{id:string}[]>`SELECT labassist_student.send_chat_message(${actor.id}::uuid,${thread}::uuid,${dto.requestId}::uuid,${dto.body},${dto.replyToId}::uuid) AS id`; return r[0];
 }); }
 async forward(actor:Actor,thread:string,dto:ForwardDto) { return this.db.$transaction(async tx=>{
  const sources=await tx.$queryRaw<{conversation_id:string}[]>`SELECT conversation_id FROM labassist_student.chat_messages WHERE id=${dto.sourceMessageId}::uuid`;
  if(!sources.length) throw new NotFoundException('Message not found.');
  const source=sources[0].conversation_id;
  for(const id of [...new Set([thread,source])].sort()) await this.lock(tx,actor,id);
  const message=await this.message(tx,actor,source,dto.sourceMessageId);
  const payload=JSON.stringify({type:'forward',conversation:thread,source:dto.sourceMessageId});
  const inserted=await tx.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.chat_messages(conversation_id,sender_id,request_key,request_payload,body,forward_from)
    VALUES(${thread}::uuid,${actor.id}::uuid,${dto.requestId}::uuid,${payload}::jsonb,${message.body},${dto.sourceMessageId}::uuid)
    ON CONFLICT(sender_id,request_key) DO NOTHING RETURNING id`;
  if(inserted.length) {
   await tx.$executeRaw`INSERT INTO labassist_student.chat_message_files(message_id,file_id,storage_key,original_name,mime_type,byte_size,sha256,attachment_kind,duration_ms)
    SELECT ${inserted[0].id}::uuid,file_id,storage_key,original_name,mime_type,byte_size,sha256,attachment_kind,duration_ms FROM labassist_student.chat_message_files WHERE message_id=${dto.sourceMessageId}::uuid`;
   await tx.$executeRaw`INSERT INTO labassist_student.chat_message_links(message_id,url,label) SELECT ${inserted[0].id}::uuid,url,label FROM labassist_student.chat_message_links WHERE message_id=${dto.sourceMessageId}::uuid`;
   return inserted[0];
  }
  const existing=await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.chat_messages WHERE sender_id=${actor.id}::uuid AND request_key=${dto.requestId}::uuid AND request_payload=${payload}::jsonb`;
  if(!existing.length) throw new NotFoundException('Request key already used.'); return existing[0];
 }); }
 async edit(actor:Actor,thread:string,id:string,dto:TextDto) { return this.db.$transaction(async tx=>{
  await this.lock(tx,actor,thread); const m=await this.message(tx,actor,thread,id); if(m.sender_id!==actor.id) throw new NotFoundException('Message not found.');
  await tx.$executeRaw`INSERT INTO labassist_student.chat_message_edits(message_id,sender_id,body) VALUES(${id}::uuid,${actor.id}::uuid,${dto.body})`; return {id};
 }); }
 async hide(actor:Actor,thread:string,id:string, everyone:boolean) { return this.db.$transaction(async tx=>{
  await this.lock(tx,actor,thread);
  if(everyone) {
   const own=await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.chat_messages WHERE id=${id}::uuid AND conversation_id=${thread}::uuid AND sender_id=${actor.id}::uuid`;
   if(!own.length) throw new NotFoundException('Message not found.'); await tx.$executeRaw`INSERT INTO labassist_student.chat_message_deletions(message_id,sender_id) VALUES(${id}::uuid,${actor.id}::uuid) ON CONFLICT DO NOTHING`;
  } else { await this.message(tx,actor,thread,id); await tx.$executeRaw`INSERT INTO labassist_student.chat_message_hidden(message_id,conversation_id,account_id) VALUES(${id}::uuid,${thread}::uuid,${actor.id}::uuid) ON CONFLICT DO NOTHING`; }
  await tx.$executeRaw`UPDATE labassist_student.notification_inbox i SET read_at=COALESCE(i.read_at,now()),dismissed_at=COALESCE(i.dismissed_at,now()) FROM labassist_student.notification_events e WHERE i.event_id=e.id AND e.message_id=${id}::uuid AND (${everyone} OR i.recipient_id=${actor.id}::uuid)`;
  return {id};
 }); }
 async reaction(actor:Actor,thread:string,id:string,reaction:string|null) { return this.db.$transaction(async tx=>{
  await this.lock(tx,actor,thread); await this.message(tx,actor,thread,id);
  await tx.$executeRaw`DELETE FROM labassist_student.chat_message_reactions WHERE message_id=${id}::uuid AND account_id=${actor.id}::uuid`;
  if(reaction) await tx.$executeRaw`INSERT INTO labassist_student.chat_message_reactions(message_id,conversation_id,account_id,reaction) VALUES(${id}::uuid,${thread}::uuid,${actor.id}::uuid,${reaction})`;
  return {id};
 }); }
 async pin(actor:Actor,thread:string,id:string,pin:boolean) { return this.db.$transaction(async tx=>{
  await this.lock(tx,actor,thread); await this.message(tx,actor,thread,id);
  if(pin) await tx.$executeRaw`INSERT INTO labassist_student.chat_message_pins(message_id,conversation_id,pinned_by) VALUES(${id}::uuid,${thread}::uuid,${actor.id}::uuid) ON CONFLICT DO NOTHING`;
  else await tx.$executeRaw`DELETE FROM labassist_student.chat_message_pins WHERE message_id=${id}::uuid AND conversation_id=${thread}::uuid`;
  return {id};
 }); }
 async pins(actor:Actor,thread:string) { return this.db.$transaction(async tx=>{await this.lock(tx,actor,thread); return tx.$queryRaw`SELECT p.message_id AS "messageId",p.pinned_by AS "pinnedBy",p.created_at AS "createdAt" FROM labassist_student.chat_message_pins p WHERE p.conversation_id=${thread}::uuid AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=p.message_id AND h.account_id=${actor.id}::uuid) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=p.message_id) ORDER BY p.created_at DESC,p.message_id`; }); }
 async mute(actor:Actor,thread:string,duration:string) { return this.db.$transaction(async tx=>{ await this.lock(tx,actor,thread);
  await tx.$executeRaw`UPDATE labassist_student.conversation_members SET muted=(${duration}<>'off'),muted_until=CASE ${duration} WHEN '8h' THEN now()+interval '8 hours' WHEN '1w' THEN now()+interval '1 week' ELSE NULL END WHERE conversation_id=${thread}::uuid AND account_id=${actor.id}::uuid`; return {duration};
 }); }
 async search(actor:Actor,thread:string,q:string,before?:string) { if(before && BigInt(before)>9223372036854775807n) throw new BadRequestException('Invalid history cursor.'); return this.db.$transaction(async tx=>{await this.lock(tx,actor,thread);const pattern=`%${q.trim().replace(/[\\%_]/g,'\\$&')}%`;
  return tx.$queryRaw`SELECT m.id,m.sequence::text AS sequence,COALESCE(e.body,m.body) AS body FROM labassist_student.chat_messages m LEFT JOIN LATERAL (SELECT body FROM labassist_student.chat_message_edits WHERE message_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1) e ON true WHERE m.conversation_id=${thread}::uuid AND (${before ?? null}::bigint IS NULL OR m.sequence<${before ?? null}::bigint) AND COALESCE(e.body,m.body) ILIKE ${pattern} AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=m.id) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid) ORDER BY m.sequence DESC LIMIT 50`;
 }); }
 async receipts(actor:Actor,thread:string,id:string) { return this.db.$transaction(async tx=>{await this.lock(tx,actor,thread);await this.message(tx,actor,thread,id);
  return tx.$queryRaw`SELECT a.id,a.full_name AS "fullName" FROM labassist_student.conversation_members cm JOIN labassist_student.accounts a ON a.id=cm.account_id JOIN labassist_student.chat_messages m ON m.id=${id}::uuid WHERE cm.conversation_id=${thread}::uuid AND cm.active AND cm.last_read_sequence>=m.sequence AND cm.account_id<>m.sender_id ORDER BY a.full_name,a.id`;
 }); }
}
@Controller('communication/conversations/:thread') @UseGuards(SessionGuard)
export class AdvancedMessagesController {
 constructor(private readonly s:AdvancedMessagesService) {}
 @Put('messages/:id/star') star(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string){return this.s.star(r.actor,t,id,true)}
 @Delete('messages/:id/star') unstar(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string){return this.s.star(r.actor,t,id,false)}
 @Post('replies') reply(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Body() d:ReplyDto){return this.s.reply(r.actor,t,d)}
 @Post('forwards') forward(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Body() d:ForwardDto){return this.s.forward(r.actor,t,d)}
 @Patch('messages/:id') edit(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string,@Body() d:TextDto){return this.s.edit(r.actor,t,id,d)}
 @Delete('messages/:id') hide(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string){return this.s.hide(r.actor,t,id,false)}
 @Delete('messages/:id/everyone') deleteAll(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string){return this.s.hide(r.actor,t,id,true)}
 @Put('messages/:id/reaction') reaction(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string,@Body() d:ReactionDto){return this.s.reaction(r.actor,t,id,d.reaction)}
 @Delete('messages/:id/reaction') removeReaction(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string){return this.s.reaction(r.actor,t,id,null)}
 @Put('messages/:id/pin') pin(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string){return this.s.pin(r.actor,t,id,true)}
 @Delete('messages/:id/pin') unpin(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string){return this.s.pin(r.actor,t,id,false)}
 @Get('pins') pins(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string){return this.s.pins(r.actor,t)}
 @Put('mute') mute(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Body() d:MuteDto){return this.s.mute(r.actor,t,d.duration)}
 @Get('search') search(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Query() d:SearchDto){return this.s.search(r.actor,t,d.q,d.before)}
 @Get('messages/:id/receipts') receipts(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string){return this.s.receipts(r.actor,t,id)}
}
@Controller('communication/starred-messages') @UseGuards(SessionGuard)
export class StarredMessagesController {
 constructor(private readonly s:AdvancedMessagesService) {}
 @Get() list(@Req() r:{actor:Actor}) { return this.s.stars(r.actor); }
}
@Module({imports:[AuthModule],providers:[AdvancedMessagesService],controllers:[AdvancedMessagesController,StarredMessagesController]}) export class AdvancedMessagesModule {}
