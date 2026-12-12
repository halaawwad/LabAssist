import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { meetingApp, meetingFixture } from "./meetings-fixture";

describe("personal message stars", () => {
 const db = new PrismaClient();
 afterAll(async () => db.$disconnect());
 it("persists, isolates and authorizes idempotent stars in direct and group conversations", async () => {
  const f = await meetingFixture(db);
  const api = await meetingApp(db, [f.students[0], f.students[1], f.outsider]);
  const [a,b,outsider] = [f.students[0],f.students[1],f.outsider];
  try {
   const direct = (await api.as(a).post("/communication/direct", {peerId:b}).expect(201)).body.id;
   const group = (await api.as(a).post("/communication/groups", {name:"Stars",members:[b]}).expect(201)).body.id;
   const put = async (actor:string,path:string,status:number) => request(api.app.getHttpServer()).put(`/v1${path}`).set("Authorization", `Bearer ${await api.token(actor)}`).expect(status);
   const self = (await db.$queryRaw<{id:string}[]>`SELECT labassist_student.open_self_conversation(${a}::uuid) AS id`)[0].id;
   const own = (await db.$queryRaw<{id:string}[]>`SELECT labassist_student.send_chat_message(${a}::uuid,${self}::uuid,${randomUUID()}::uuid,'private') AS id`)[0].id;
   const selfPath = `/communication/conversations/${self}/messages/${own}/star`;
   await put(a,selfPath,200);
   await put(b,selfPath,404);
   expect((await api.as(a).get("/communication/starred-messages").expect(200)).body.some((x:{id:string})=>x.id===own)).toBe(true);
   for (const [thread,section] of [[direct,"direct"],[group,"groups"]]) {
    const message = (await api.as(a).post(`/communication/${section}/${thread}/messages`, {requestId:randomUUID(),body:"star me"}).expect(201)).body.id;
    const path = `/communication/conversations/${thread}/messages/${message}/star`;
    await put(outsider,path,404);
    await Promise.all(Array.from({length:4}, () => put(a,path,200)));
    expect((await api.as(a).get("/communication/starred-messages").expect(200)).body.some((x:{id:string})=>x.id===message)).toBe(true);
    expect((await api.as(b).get("/communication/starred-messages").expect(200)).body.some((x:{id:string})=>x.id===message)).toBe(false);
    expect((await api.as(a).get(`/communication/${section}/${thread}/messages`).expect(200)).body.find((x:{id:string})=>x.id===message).starred).toBe(true);
    await put(b,path,200);
    await Promise.all(Array.from({length:4}, () => api.as(a).delete(path).expect(200)));
    expect((await api.as(a).get("/communication/starred-messages").expect(200)).body.some((x:{id:string})=>x.id===message)).toBe(false);
    expect((await api.as(b).get("/communication/starred-messages").expect(200)).body.some((x:{id:string})=>x.id===message)).toBe(true);
   }
  } finally { await api.app.close(); }
 },120000);
});
