import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { meetingApp, meetingFixture } from "./meetings-fixture";

describe("star state across authenticated sessions", () => {
 const db = new PrismaClient();
 afterAll(async () => db.$disconnect());
 it("survives independent logins and filters hidden, deleted and inaccessible messages", async () => {
  const f = await meetingFixture(db), a=f.students[0], b=f.students[1];
  const api = await meetingApp(db,[a,b,f.outsider]);
  try {
   const [{email}] = await db.$queryRaw<{email:string}[]>`SELECT email FROM labassist_student.accounts WHERE id=${a}::uuid`;
   const login = async () => (await request(api.app.getHttpServer()).post('/v1/auth/login').send({role:'STUDENT',identifier:email,password:'Acceptance123!'}).expect(201)).body.accessToken as string;
   const web = await login(), mobile = await login();
   const send = (token:string,method:'get'|'put'|'delete'|'post',path:string) => request(api.app.getHttpServer())[method](`/v1${path}`).set('Authorization',`Bearer ${token}`);
   const direct = (await api.as(a).post('/communication/direct',{peerId:b}).expect(201)).body.id;
   const id = (await api.as(a).post(`/communication/direct/${direct}/messages`,{requestId:randomUUID(),body:'shared across sessions'}).expect(201)).body.id;
   const star=`/communication/conversations/${direct}/messages/${id}/star`;
   await Promise.all(Array.from({length:4},()=>send(web,'put',star).expect(200)));
   const rows = await db.$queryRaw<{n:bigint}[]>`SELECT count(*) AS n FROM labassist_student.chat_message_stars WHERE message_id=${id}::uuid AND account_id=${a}::uuid`;
   expect(Number(rows[0].n)).toBe(1);
   expect((await send(mobile,'get','/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===id)).toBe(true);
   expect((await api.as(b).get('/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===id)).toBe(false);
   await Promise.all([send(web,'put',star).expect(200),send(mobile,'delete',star).expect(200)]);
   const afterRace = await db.$queryRaw<{n:bigint}[]>`SELECT count(*) AS n FROM labassist_student.chat_message_stars WHERE message_id=${id}::uuid AND account_id=${a}::uuid`;
   expect((await send(web,'get','/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===id)).toBe(Number(afterRace[0].n)===1);
   await send(mobile,'delete',star).expect(200);
   await send(mobile,'delete',star).expect(200);
   expect((await send(web,'get','/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===id)).toBe(false);
   await send(web,'put',star).expect(200);
   await send(web,'post','/auth/logout').expect(201);
   const fresh=await login();
   expect((await send(fresh,'get','/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===id)).toBe(true);
   await send(fresh,'delete',`/communication/conversations/${direct}/messages/${id}`).expect(200);
   expect((await send(fresh,'get','/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===id)).toBe(false);
   await send(fresh,'put',star).expect(404);
   const group=(await api.as(a).post('/communication/groups',{name:'Access test',members:[b]}).expect(201)).body.id;
   const groupMessage=(await api.as(a).post(`/communication/groups/${group}/messages`,{requestId:randomUUID(),body:'group'}).expect(201)).body.id;
   await request(api.app.getHttpServer()).put(`/v1/communication/conversations/${group}/messages/${groupMessage}/star`).set('Authorization',`Bearer ${await api.token(b)}`).expect(200);
   await api.as(b).post(`/communication/groups/${group}/leave`).expect(201);
   expect((await api.as(b).get('/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===groupMessage)).toBe(false);
   const deleted=(await api.as(a).post(`/communication/direct/${direct}/messages`,{requestId:randomUUID(),body:'deleted'}).expect(201)).body.id;
   await send(fresh,'put',`/communication/conversations/${direct}/messages/${deleted}/star`).expect(200);
   await send(fresh,'delete',`/communication/conversations/${direct}/messages/${deleted}/everyone`).expect(200);
   expect((await send(fresh,'get','/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===deleted)).toBe(false);
   expect((await api.as(f.outsider).get('/communication/starred-messages').expect(200)).body.some((m:{id:string})=>m.id===deleted)).toBe(false);
  } finally { await api.app.close(); }
 },120000);
});
