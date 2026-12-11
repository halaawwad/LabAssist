import { reportFilesRoot } from "../common/storage/report-files-root";
import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { AuthModule } from '../auth/auth.module';
import { SessionGuard } from '../auth/guards/session.guard';
import { Actor } from '../common/security/identity';
import { Database } from '../database/database.service';
import { Prisma } from '@prisma/client';
import { validateCompoundDocument, validateZipContainer } from './document-containers';

const LIMIT=25*1024*1024;
type Upload={originalname:string;buffer:Buffer;size:number};
class SendFilesDto { @IsUUID() requestId!:string; @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ArrayUnique() @IsUUID('all',{each:true}) files!:string[]; @IsOptional() @IsString() @MaxLength(4000) body?:string; @IsOptional() @IsUUID() voiceFileId?:string; @IsOptional() @IsInt() @Min(0) @Max(86400000) durationMs?:number; }
function fileMime(name:string,bytes:Buffer):string {
 const ext=extname(name).toLowerCase(), head=bytes.subarray(0,16), zip=head.subarray(0,4).equals(Buffer.from([80,75,3,4]));
 if(ext==='.pdf' && head.subarray(0,5).toString()==='%PDF-') return 'application/pdf';
 if(ext==='.png' && head.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
 if(['.jpg','.jpeg'].includes(ext) && head[0]===255 && head[1]===216 && head[2]===255) return 'image/jpeg';
 if(ext==='.webp' && head.subarray(0,4).toString()==='RIFF' && head.subarray(8,12).toString()==='WEBP') return 'image/webp';
 if(ext==='.gif' && ['GIF87a','GIF89a'].includes(head.subarray(0,6).toString())) return 'image/gif';
 const office:Record<string,string>={'.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','.zip':'application/zip'};
 if(office[ext] && zip) return office[ext];
 if(['.doc','.xls','.ppt'].includes(ext) && head.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex'))) return ({'.doc':'application/msword','.xls':'application/vnd.ms-excel','.ppt':'application/vnd.ms-powerpoint'} as Record<string,string>)[ext];
 if(['.txt','.md','.csv','.json','.js','.ts','.tsx','.jsx','.py','.java','.c','.h','.cpp','.cs','.html','.css','.xml','.sql','.ino'].includes(ext) && !bytes.includes(0) && Buffer.from(bytes.toString('utf8'),'utf8').equals(bytes)) return 'text/plain';
 if(ext==='.mp4' && head.subarray(4,8).toString()==='ftyp') return 'video/mp4';
 if(ext==='.mov' && head.subarray(4,8).toString()==='ftyp') return 'video/quicktime';
 if(ext==='.mp3' && (head.subarray(0,3).toString()==='ID3' || (head[0]===255 && (head[1]&0xe0)===0xe0))) return 'audio/mpeg';
 if(ext==='.wav' && head.subarray(0,4).toString()==='RIFF' && head.subarray(8,12).toString()==='WAVE') return 'audio/wav';
 if(ext==='.ogg' && head.subarray(0,4).toString()==='OggS') return 'audio/ogg';
 if(ext==='.flac' && head.subarray(0,4).toString()==='fLaC') return 'audio/flac';
 if(['.webm'].includes(ext) && head.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))) return 'video/webm';
 if(ext==='.weba' && head.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))) return 'audio/webm';
 if(ext==='.mkv' && head.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))) return 'video/x-matroska';
 if(['.m4a','.aac'].includes(ext) && head.subarray(4,8).toString()==='ftyp') return 'audio/mp4';
 throw new BadRequestException('Unsupported file type or invalid file content.');
}
@Injectable()
export class CommunicationFilesService {
 constructor(private db:Database) {}
 private root(){return reportFilesRoot();}
 private async check(tx:Prisma.TransactionClient,actor:Actor,thread:string) {
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.conversations WHERE id=${thread}::uuid AND kind IN ('DIRECT','GROUP','SELF') FOR UPDATE`;
  const a=await tx.$queryRaw<{ok:boolean}[]>`SELECT labassist_student.communication_active_member(${actor.id}::uuid,${thread}::uuid) AS ok`;
  if(!rows.length||!a[0]?.ok) throw new NotFoundException('Conversation not found.');
 }
 async upload(actor:Actor,thread:string,file:Upload) {
  if(!file || !file.buffer || file.size<1 || file.size>LIMIT || file.buffer.length!==file.size) throw new BadRequestException('File must be between 1 byte and 25 MB.');
  const name=basename(file.originalname.replaceAll('\\','/')).replace(/[\x00-\x1f\x7f]/g,'').slice(0,200);
  if(!name) throw new BadRequestException('File name required.');
  const mime=fileMime(name,file.buffer),extension=extname(name).toLowerCase();
  if (['.zip','.docx','.xlsx','.pptx'].includes(extension)) await validateZipContainer(file.buffer,extension);
  if (['.doc','.xls','.ppt'].includes(extension)) validateCompoundDocument(file.buffer,extension);
  const id=randomUUID(),key=`messages/${thread}/${id}`,sha=createHash('sha256').update(file.buffer).digest('hex'),target=join(this.root(),key);
  let written=false;
  try { return await this.db.$transaction(async tx=>{ await this.check(tx,actor,thread); await mkdir(resolve(target,'..'),{recursive:true});await writeFile(target,file.buffer,{flag:'wx'});written=true;
   await tx.$executeRaw`INSERT INTO labassist_student.files(id,uploaded_by,storage_key,original_name,mime_type,byte_size,sha256,status) VALUES(${id}::uuid,${actor.id}::uuid,${key},${name},${mime},${file.size},${sha},'READY')`;return {id,name,mime,size:file.size}; }); }
  catch(e){if(written) await unlink(target).catch(()=>undefined);throw e;}
 }
 async send(actor:Actor,thread:string,dto:SendFilesDto) {return this.db.$transaction(async tx=>{
  await this.check(tx,actor,thread);
  const found=await tx.$queryRaw<{id:string;storage_key:string;original_name:string;mime_type:string;byte_size:bigint;sha256:string}[]>`SELECT id,storage_key,original_name,mime_type,byte_size,sha256 FROM labassist_student.files WHERE id IN (${Prisma.join(dto.files.map(x=>Prisma.sql`${x}::uuid`))}) AND uploaded_by=${actor.id}::uuid AND status='READY' AND storage_key LIKE ${`messages/${thread}/%`} ORDER BY id FOR SHARE`;
  if(found.length!==dto.files.length) throw new NotFoundException('Attachment not found.');
  if ((dto.voiceFileId === undefined) !== (dto.durationMs === undefined)) throw new BadRequestException('Voice duration and file are required together.');
  if (dto.voiceFileId && !found.some(f=>f.id===dto.voiceFileId && f.mime_type.startsWith('audio/'))) throw new BadRequestException('Voice file must be an audio attachment.');
  const payload=JSON.stringify({type:'attachments',conversation:thread,files:[...dto.files].sort(),body:dto.body??'',voiceFileId:dto.voiceFileId??null,durationMs:dto.durationMs??null});
  const inserted=await tx.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.chat_messages(conversation_id,sender_id,request_key,request_payload,body) VALUES(${thread}::uuid,${actor.id}::uuid,${dto.requestId}::uuid,${payload}::jsonb,${dto.body??''}) ON CONFLICT(sender_id,request_key) DO NOTHING RETURNING id`;
  if(!inserted.length){ const existing=await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.chat_messages WHERE sender_id=${actor.id}::uuid AND request_key=${dto.requestId}::uuid AND request_payload=${payload}::jsonb`; if(!existing.length) throw new BadRequestException('Request key already used.');return existing[0]; }
  for(const f of found) await tx.$executeRaw`INSERT INTO labassist_student.chat_message_files(message_id,file_id,storage_key,original_name,mime_type,byte_size,sha256,attachment_kind,duration_ms) VALUES(${inserted[0].id}::uuid,${f.id}::uuid,${f.storage_key},${f.original_name},${f.mime_type},${f.byte_size},${f.sha256},${f.id===dto.voiceFileId ? 'VOICE' : 'FILE'},${f.id===dto.voiceFileId ? dto.durationMs ?? null : null})`;
  return inserted[0];
 });}
 async download(actor:Actor,thread:string,file:string) { return this.db.$transaction(async tx=>{await this.check(tx,actor,thread);
  const rows=await tx.$queryRaw<{storage_key:string;original_name:string;mime_type:string}[]>`SELECT f.storage_key,f.original_name,f.mime_type FROM labassist_student.files f WHERE f.id=${file}::uuid AND f.status='READY' AND (
   (f.uploaded_by=${actor.id}::uuid AND f.storage_key LIKE ${`messages/${thread}/%`} AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_files any_file WHERE any_file.file_id=f.id)) OR
   EXISTS(SELECT 1 FROM labassist_student.chat_message_files mf JOIN labassist_student.chat_messages m ON m.id=mf.message_id WHERE mf.file_id=f.id AND m.conversation_id=${thread}::uuid AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=m.id)))`;
  if(!rows.length) throw new NotFoundException('File not found.');
  try{return {...rows[0],bytes:await readFile(join(this.root(),rows[0].storage_key))};}catch{throw new NotFoundException('File not found.');}
 }); }
 async list(actor:Actor,thread:string){return this.db.$transaction(async tx=>{await this.check(tx,actor,thread);return tx.$queryRaw`SELECT mf.message_id AS "messageId",mf.file_id AS "fileId",mf.original_name AS name,mf.mime_type AS mime,mf.byte_size::text AS size,m.created_at AS "createdAt" FROM labassist_student.chat_message_files mf JOIN labassist_student.chat_messages m ON m.id=mf.message_id WHERE m.conversation_id=${thread}::uuid AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid) AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_deletions d WHERE d.message_id=m.id) ORDER BY m.sequence DESC LIMIT 100`;});}
}
@Controller('communication/conversations/:thread/files') @UseGuards(SessionGuard)
export class CommunicationFilesController {
 constructor(private files:CommunicationFilesService){}
 @Post() @UseInterceptors(FileInterceptor('file',{limits:{fileSize:LIMIT,files:1}})) upload(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@UploadedFile() f:Upload){return this.files.upload(r.actor,t,f)}
 @Post('messages') send(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Body() d:SendFilesDto){return this.files.send(r.actor,t,d)}
 @Get() list(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string){return this.files.list(r.actor,t)}
 @Get(':id') async get(@Req() r:{actor:Actor},@Param('thread',ParseUUIDPipe) t:string,@Param('id',ParseUUIDPipe) id:string,@Res() response:{setHeader:(name:string,value:string)=>void;send:(data:Buffer)=>void}){const f=await this.files.download(r.actor,t,id);response.setHeader('Content-Type',f.mime_type);response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('Content-Disposition',`inline; filename*=UTF-8\x27\x27${encodeURIComponent(f.original_name)}`);response.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");response.send(f.bytes)}
}
@Module({imports:[AuthModule],providers:[CommunicationFilesService],controllers:[CommunicationFilesController]}) export class CommunicationFilesModule {}
