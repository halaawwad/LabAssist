import { PrismaClient } from "@prisma/client";
import request from "supertest";
import WebSocket from "ws";
import { randomUUID } from "node:crypto";
import { AddressInfo } from "node:net";
import { Database } from "../../src/database/database.service";
import { AuthService } from "../../src/auth/services/auth.service";
import { startCommunicationRealtime } from "../../src/communication/communication-realtime";
import { meetingApp, meetingFixture } from "./meetings-fixture";

const hash = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
describe("direct messaging permissions over authenticated HTTP", () => {
  const db = new PrismaClient();
  afterAll(async () => db.$disconnect());

  it("lets every role message every other role and distinct same-role accounts, without duplicates", async () => {
    const f = await meetingFixture(db);
    const head2 = randomUUID();
    await db.$executeRaw`INSERT INTO labassist_student.accounts(id,role,full_name,email,status,password_hash,activated_at) VALUES (${head2}::uuid,'DEPARTMENT_HEAD','Second head',${`head2-${head2.slice(0, 8)}@najah.edu`},'ACTIVE',${hash},now())`;
    const byRole: Record<string, string[]> = { STUDENT: [f.students[0], f.students[1]], SUPERVISOR: [f.supervisorA, f.supervisorB], WORKSHOP_MANAGER: [f.manager], DEPARTMENT_HEAD: [f.head, head2] };
    const api = await meetingApp(db, [...Object.values(byRole).flat(), f.outsider]);
    try {
      let combinations = 0;
      for (const [senderRole, senders] of Object.entries(byRole)) for (const [recipientRole, recipients] of Object.entries(byRole)) {
        const sender = senders[0], recipient = senderRole === recipientRole ? recipients[1] : recipients[0];
        if (!recipient) continue; // Only one active workshop manager can exist (one_current_workshop_manager index).
        const opened = await Promise.all([api.as(sender).post("/communication/direct", { peerId: recipient }).expect(201), api.as(recipient).post("/communication/direct", { peerId: sender }).expect(201)]);
        expect(opened[0].body.id).toBe(opened[1].body.id);
        const sent = (await api.as(sender).post(`/communication/direct/${opened[0].body.id}/messages`, { requestId: randomUUID(), body: `${senderRole}->${recipientRole}` }).expect(201)).body;
        const history = (await api.as(recipient).get(`/communication/direct/${opened[0].body.id}/messages`).expect(200)).body;
        expect(history.some((m: { id: string }) => m.id === sent.id)).toBe(true);
        combinations++;
      }
      expect(combinations).toBe(15);
      const pair = (await api.as(f.students[0]).post("/communication/direct", { peerId: f.students[1] }).expect(201)).body.id;
      await api.as(f.outsider).get(`/communication/direct/${pair}/messages`).expect(404);
      await api.as(f.outsider).post(`/communication/direct/${pair}/messages`, { requestId: randomUUID(), body: "intrude" }).expect(404);
      await api.as(f.students[0]).post("/communication/direct", { peerId: f.students[0] }).expect(404);
      await api.as(f.students[0]).post("/communication/direct", { peerId: "nope" }).expect(400);
      await api.as(f.students[0]).post(`/communication/direct/${pair}/messages`, { requestId: randomUUID(), body: "   " }).expect(400);
      await request(api.app.getHttpServer()).get("/v1/communication/conversations").expect(401);
      await request(api.app.getHttpServer()).get("/v1/communication/conversations").set("Authorization", "Bearer invalid").expect(401);
      // Deactivation: the account's sessions stop working and nobody can open a new conversation with it.
      await api.token(f.students[1]);
      await db.$executeRaw`UPDATE labassist_student.accounts SET status='DISABLED' WHERE id=${f.students[1]}::uuid`;
      await api.as(f.students[1]).get("/communication/conversations").expect(401);
      await api.as(f.supervisorA).post("/communication/direct", { peerId: f.students[1] }).expect(404);
      await api.as(f.students[0]).post(`/communication/direct/${pair}/messages`, { requestId: randomUUID(), body: "after disable" }).expect(201);
      await db.$executeRaw`UPDATE labassist_student.accounts SET status='ACTIVE' WHERE id=${f.students[1]}::uuid`;
    } finally { await api.app.close(); }
  }, 120000);

  it("delivers typing indicators between clients connected to different API processes", async () => {
    const f = await meetingFixture(db);
    const one = await meetingApp(db, [f.students[0], f.students[1]]), two = await meetingApp(db, [f.students[0], f.students[1]]);
    const transports = [startCommunicationRealtime(one.app.getHttpServer(), one.app.get(Database), one.app.get(AuthService)), startCommunicationRealtime(two.app.getHttpServer(), two.app.get(Database), two.app.get(AuthService))];
    await one.app.listen(0, "127.0.0.1"); await two.app.listen(0, "127.0.0.1");
    const sockets: WebSocket[] = [];
    const connect = (app: typeof one.app, token: string) => {
      const ws = new WebSocket(`ws://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/v1/communication/realtime`); sockets.push(ws);
      const frames: any[] = [];
      ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())));
      ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token })));
      const next = async (predicate: (x: any) => boolean) => { for (let i = 0; i < 160; i++) { const hit = frames.find(predicate); if (hit) return hit; await new Promise((r) => setTimeout(r, 50)); } throw new Error("Timed out waiting for frame"); };
      return { ws, next, send: (v: object) => ws.send(JSON.stringify(v)) };
    };
    try {
      const group = (await one.as(f.students[0]).post("/communication/groups", { name: "Cross-process", members: [f.students[1]] }).expect(201)).body.id;
      const a = connect(one.app, await one.token(f.students[0])), b = connect(two.app, await two.token(f.students[1]));
      await a.next((x) => x.type === "ready"); await b.next((x) => x.type === "ready");
      a.send({ type: "subscribe", conversationId: group }); b.send({ type: "subscribe", conversationId: group });
      await a.next((x) => x.type === "subscribed"); await b.next((x) => x.type === "subscribed");
      await new Promise((r) => setTimeout(r, 500));
      a.send({ type: "typing", conversationId: group, active: true });
      const typing = await b.next((x) => x.type === "typing");
      expect(typing).toEqual({ type: "typing", conversationId: group, accountId: f.students[0], active: true });
      const sent = (await one.as(f.students[0]).post(`/communication/groups/${group}/messages`, { requestId: randomUUID(), body: "cross" }).expect(201)).body.id;
      expect((await b.next((x) => x.type === "change" && x.subjectId === sent)).kind).toBe("message");
    } finally { for (const s of sockets) s.terminate(); for (const t of transports) t.close(); await one.app.close(); await two.app.close(); }
  }, 60000);
});
