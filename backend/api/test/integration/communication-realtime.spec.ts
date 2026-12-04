import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as argon2 from 'argon2';
import WebSocket from 'ws';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { Database } from '../../src/database/database.service';
import { AuthService } from '../../src/auth/services/auth.service';
import { Mailer } from '../../src/mail/services/mailer.service';
import { MailQueue } from '../../src/mail/services/mail-queue.service';
import { startCommunicationRealtime } from '../../src/communication/communication-realtime';
import { attendanceFixture } from './attendance-fixture';

function peer(url:string,token:string,cursor?:string){
 const ws=new WebSocket(url),messages:any[]=[],waiting:{predicate:(x:any)=>boolean; resolve:(x:any)=>void}[]=[];
 ws.on('message',raw=>{const v=JSON.parse(raw.toString());messages.push(v);for(const item of [...waiting])if(item.predicate(v)){waiting.splice(waiting.indexOf(item),1);item.resolve(v);}});
 ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token,...(cursor===undefined?{}:{cursor})})));
 const next=(predicate:(x:any)=>boolean)=>new Promise<any>((resolve,reject)=>{const found=messages.find(predicate);if(found)return resolve(found);const timer=setTimeout(()=>reject(new Error('Timed out waiting for realtime event')),8000);waiting.push({predicate,resolve:x=>{clearTimeout(timer);resolve(x)}});});
 return {ws,messages,next,send:(value:object)=>ws.send(JSON.stringify(value))};
}
describe('realtime messaging over WebSocket',()=>{
 const db=new PrismaClient(); afterAll(async()=>db.$disconnect());
 it('authenticates, enforces membership, delivers and replays committed changes',async()=>{
  const f=await db.$transaction(tx=>attendanceFixture(tx),{timeout:30000});const password='Acceptance123!', hash=await argon2.hash(password);
  await db.$executeRaw`UPDATE labassist_student.accounts SET password_hash=${hash} WHERE id IN (${f.students[0]}::uuid,${f.students[1]}::uuid)`;
  const accounts=await db.$queryRaw<{id:string;email:string}[]>`SELECT id,email FROM labassist_student.accounts WHERE id IN (${f.students[0]}::uuid,${f.students[1]}::uuid)`;
  const mod=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(Mailer).useValue({send:async()=>undefined}).overrideProvider(MailQueue).useValue({}).compile();
  const app=configureApp(mod.createNestApplication());await app.init();const transport=startCommunicationRealtime(app.getHttpServer(),app.get(Database),app.get(AuthService));await app.listen(0,'127.0.0.1');
  const sockets:WebSocket[]=[];
  try{
   const login=async(id:string)=>(await request(app.getHttpServer()).post('/v1/auth/login').send({role:'STUDENT',identifier:accounts.find(a=>a.id===id)!.email,password}).expect(201)).body.accessToken as string;
   const token=await login(f.students[0]),otherToken=await login(f.students[1]);
   const group=(await request(app.getHttpServer()).post('/v1/communication/groups').set('Authorization',`Bearer ${token}`).send({name:'Realtime',members:[]}).expect(201)).body.id;
   const url=`ws://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/v1/communication/realtime`;
   const denied=peer(url,'not-a-valid-token');sockets.push(denied.ws);await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Invalid authentication accepted')),5000);denied.ws.once('close',code=>{clearTimeout(timer);expect(code).toBe(1008);resolve();});});
   const a=peer(url,token),b=peer(url,otherToken);sockets.push(a.ws,b.ws);const initial=await a.next(x=>x.type==='ready');await b.next(x=>x.type==='ready');
   a.send({type:'subscribe',conversationId:group});await a.next(x=>x.type==='subscribed');
   b.send({type:'subscribe',conversationId:group});await b.next(x=>x.type==='denied');
   const sent=(await request(app.getHttpServer()).post(`/v1/communication/groups/${group}/messages`).set('Authorization',`Bearer ${token}`).send({requestId:randomUUID(),body:'live'}).expect(201)).body.id;
   const change=await a.next(x=>x.type==='change'&&x.subjectId===sent);expect(change.kind).toBe('message');
   expect(b.messages.some(x=>x.subjectId===sent)).toBe(false);
   a.ws.close(); const resumed=peer(url,token,initial.cursor);sockets.push(resumed.ws);await resumed.next(x=>x.type==='ready');const replay=await resumed.next(x=>x.type==='change'&&x.subjectId===sent);expect(replay.id).toBe(change.id);
   await request(app.getHttpServer()).post(`/v1/communication/groups/${group}/members`).set('Authorization',`Bearer ${token}`).send({accountId:f.students[1]}).expect(201);
   b.send({type:'subscribe',conversationId:group});await b.next(x=>x.type==='subscribed');resumed.send({type:'subscribe',conversationId:group});await resumed.next(x=>x.type==='subscribed');
   resumed.send({type:'typing',conversationId:group,active:true});expect((await b.next(x=>x.type==='typing')).accountId).toBe(f.students[0]);
   await request(app.getHttpServer()).delete(`/v1/communication/groups/${group}/members/${f.students[1]}`).set('Authorization',`Bearer ${token}`).expect(200);
   await b.next(x=>x.type==='change'&&x.kind==='membership'&&x.subjectId===f.students[1]);
   b.send({type:'subscribe',conversationId:group});await b.next(x=>x.type==='denied');
  }finally{for(const s of sockets)s.terminate();transport.close();await app.close();}
 },60000);
});
