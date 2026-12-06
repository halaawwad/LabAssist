import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { Database } from '../../src/database/database.service';
import { AuthService } from '../../src/auth/services/auth.service';
import { startCommunicationRealtime } from '../../src/communication/communication-realtime';
import { meetingFixture, meetingApp, slot } from './meetings-fixture';
import { meetingUnreadCounts } from '../../../../shared/meetings/attention';
import { markVisibleMeetingUpdates } from '../../../../shared/meetings/visible-read';

describe('meeting badge updates through real HTTP and WebSocket APIs', () => {
  const db = new PrismaClient();
  it('deduplicates cancellation updates, persists scoped reads and notifies two authenticated clients', async () => {
    const f = await meetingFixture(db);
    const api = await meetingApp(db, [f.students[0], f.supervisorA]);
    const transport = startCommunicationRealtime(api.app.getHttpServer(), api.app.get(Database), api.app.get(AuthService));
    await api.app.listen(0, '127.0.0.1');
    const token = await api.token(f.students[0]);
    const url = `ws://127.0.0.1:${(api.app.getHttpServer().address() as AddressInfo).port}/v1/communication/realtime`;
    const sockets = [new WebSocket(url), new WebSocket(url)];
    const counts = [0, 0];
    const waitFor = async (predicate: () => boolean) => { const end = Date.now() + 8000; while (!predicate()) { if (Date.now() > end) throw Error('Realtime update timed out'); await new Promise(r => setTimeout(r, 50)); } };
    try {
      sockets.forEach((ws, i) => { ws.on('open', () => ws.send(JSON.stringify({type:'auth', token}))); ws.on('message', raw => { if (JSON.parse(raw.toString()).type === 'notifications') counts[i]++; }); });
      await waitFor(() => counts.every(n => n > 0));
      const create = async (hours:number) => (await api.as(f.supervisorA).post('/meetings', {requestId:randomUUID(), projectId:f.project, title:'Badge verification', agenda:'', type:'WORKSHOP', ...slot(hours)}).expect(201)).body;
      const first = await create(250), second = await create(254);
      await api.as(f.supervisorA).post(`/meetings/${first.id}/cancel`, {expectedRevision:first.revision}).expect(201);
      await waitFor(() => counts.every(n => n > 1));
      const fetchState = async () => ({ meetings:(await api.as(f.students[0]).get('/meetings').expect(200)).body, notifications:(await api.as(f.students[0]).get('/notifications').expect(200)).body });
      let current = await fetchState();
      expect(meetingUnreadCounts('student', current.meetings, current.notifications)).toMatchObject({all:2, cancelled:1, upcoming:1});
      const client = { authorizedRequest: async <T>(path:string, method?:string):Promise<T> => (await (method === 'POST' ? api.as(f.students[0]).post(path) : api.as(f.students[0]).get(path)).expect(method === 'POST' ? 201 : 200)).body as T };
      const before = [...counts];
      expect(await markVisibleMeetingUpdates(client, [first.id], [])).toBe(true);
      await waitFor(() => counts.every((n,i) => n > before[i]));
      current = await fetchState();
      expect(meetingUnreadCounts('student', current.meetings, current.notifications)).toMatchObject({all:1, cancelled:0, upcoming:1});
      expect(current.notifications.filter((n:{meetingId:string;readAt:string|null}) => n.meetingId === first.id).every((n:{readAt:string|null}) => n.readAt)).toBe(true);
      expect(current.notifications.some((n:{meetingId:string;readAt:string|null}) => n.meetingId === second.id && !n.readAt)).toBe(true);
      await api.as(f.supervisorA).post(`/meetings/${second.id}/cancel`, {expectedRevision:second.revision}).expect(201);
      current = await fetchState();
      expect(meetingUnreadCounts('student', current.meetings, current.notifications)).toMatchObject({all:1, cancelled:1});
      const request = (await api.as(f.students[0]).post('/meeting-requests', {requestId:randomUUID(),projectId:f.project,supervisorId:f.supervisorA,title:'Supervisor badge',agenda:'',type:'WORKSHOP',...slot(258)}).expect(201)).body;
      const supState = async () => ({meetings:(await api.as(f.supervisorA).get('/meetings').expect(200)).body,notifications:(await api.as(f.supervisorA).get('/notifications').expect(200)).body});
      let sup = await supState();
      expect(meetingUnreadCounts('supervisor',sup.meetings,sup.notifications).requests).toBeGreaterThan(0);
      const supClient = { authorizedRequest: async <T>(path:string, method?:string):Promise<T> => (await (method === 'POST' ? api.as(f.supervisorA).post(path) : api.as(f.supervisorA).get(path)).expect(method === 'POST' ? 201 : 200)).body as T };
      expect(await markVisibleMeetingUpdates(supClient,[],[request.id])).toBe(true);
      sup = await supState();
      expect(sup.notifications.filter((n:{meetingRequestId:string})=>n.meetingRequestId===request.id).every((n:{readAt:string|null})=>n.readAt)).toBe(true);
    } finally { sockets.forEach(s => s.terminate()); transport.close(); await api.app.close(); }
  }, 90000);
  afterAll(async () => db.$disconnect());
});
