import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { meetingApp, meetingFixture } from "./meetings-fixture";

describe("production self conversation", () => {
 const db = new PrismaClient();
 afterAll(async () => db.$disconnect());
 it("opens the same private conversation for all roles and supports text, files and personal stars", async () => {
  const f = await meetingFixture(db);
  const users = [f.students[0], f.supervisorA, f.manager, f.head];
  const api = await meetingApp(db, [...users,f.outsider]);
  const root = await mkdtemp(join(tmpdir(),"labassist-self-"));
  const original = process.env.REPORT_FILES_ROOT;
  process.env.REPORT_FILES_ROOT = root;
  try {
   for (const actor of users) {
    const self = (await api.as(actor).post("/communication/self").expect(201)).body.id;
    expect((await api.as(actor).post("/communication/self").expect(201)).body.id).toBe(self);
    expect((await api.as(actor).get("/communication/conversations").expect(200)).body.some((c:{id:string})=>c.id===self)).toBe(true);
    await api.as(f.outsider).get(`/communication/direct/${self}/messages`).expect(404);
    const id = (await api.as(actor).post(`/communication/direct/${self}/messages`,{requestId:randomUUID(),body:"private text"}).expect(201)).body.id;
    const token = await api.token(actor);
    await request(api.app.getHttpServer()).put(`/v1/communication/conversations/${self}/messages/${id}/star`).set("Authorization",`Bearer ${token}`).expect(200);
    expect((await api.as(actor).get(`/communication/direct/${self}/messages`).expect(200)).body.find((m:{id:string})=>m.id===id).starred).toBe(true);
    const file = await request(api.app.getHttpServer()).post(`/v1/communication/conversations/${self}/files`).set("Authorization",`Bearer ${token}`).attach("file",Buffer.from("private"),"note.txt").expect(201);
    const sent = (await api.as(actor).post(`/communication/conversations/${self}/files/messages`,{requestId:randomUUID(),files:[file.body.id],body:"file"}).expect(201)).body.id;
    expect((await api.as(actor).get(`/communication/direct/${self}/messages`).expect(200)).body.find((m:{id:string})=>m.id===sent).attachments).toHaveLength(1);
    await api.as(f.outsider).get(`/communication/conversations/${self}/files/${file.body.id}`).expect(404);
   }
  } finally { if (original === undefined) delete process.env.REPORT_FILES_ROOT; else process.env.REPORT_FILES_ROOT=original; await api.app.close(); await rm(root,{recursive:true,force:true}); }
 },120000);
});
