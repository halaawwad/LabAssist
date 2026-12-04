import type { Server, IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { AuthService } from '../auth/services/auth.service';
import { Database } from '../database/database.service';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

export interface TypingFrame { origin: string; conversationId: string; accountId: string; active: boolean; }
export interface TypingBus { publish(frame: TypingFrame): Promise<void>; listen(handler: (frame: TypingFrame) => void): void; close(): void; }
const TYPING_CHANNEL='labassist_typing';
const isTypingFrame=(value:unknown):value is TypingFrame=>{const v=value as Partial<TypingFrame>|null;return !!v&&typeof v.origin==='string'&&typeof v.conversationId==='string'&&UUID.test(v.conversationId)&&typeof v.accountId==='string'&&UUID.test(v.accountId)&&typeof v.active==='boolean';};
const listenerUrl=()=>{const raw=process.env.DATABASE_URL;if(!raw)return undefined;const url=new URL(raw);url.searchParams.delete('schema');return url.toString();};

/** Ephemeral cross-process typing transport using the existing PostgreSQL server (LISTEN/NOTIFY). */
export function createTypingBus(db: Database): TypingBus {
 let listener: Client | undefined, closed=false, retry: NodeJS.Timeout | undefined;
 const handlers: ((frame: TypingFrame) => void)[] = [];
 const connect=async()=>{
  const connectionString=listenerUrl(); if(!connectionString||closed) return;
  const client=new Client({connectionString});
  client.on('error',()=>{ if(listener===client) listener=undefined; void client.end().catch(()=>undefined); if(!closed){ retry=setTimeout(()=>void connect(),2000); retry.unref(); } });
  client.on('notification',note=>{ if(note.channel!==TYPING_CHANNEL||!note.payload) return; try{ const frame=JSON.parse(note.payload) as unknown; if(isTypingFrame(frame)) for(const handler of handlers) handler(frame); }catch{ /* ignore malformed frames */ } });
  try { await client.connect(); await client.query(`LISTEN ${TYPING_CHANNEL}`); if(closed) { await client.end(); return; } listener=client; }
  catch { void client.end().catch(()=>undefined); if(!closed){ retry=setTimeout(()=>void connect(),2000); retry.unref(); } }
 };
 void connect();
 return {
  publish: async frame => { await db.$executeRaw`SELECT pg_notify(${TYPING_CHANNEL}, ${JSON.stringify(frame)})`.catch(()=>undefined); },
  listen: handler => { handlers.push(handler); },
  close: () => { closed=true; if(retry) clearTimeout(retry); const client=listener; listener=undefined; if(client) void client.end().catch(()=>undefined); },
 };
}

interface ClientState { socket: WebSocket; token: string; actor: string; cursor: bigint; subscriptions: Set<string>; polling: boolean; lastTyping: number; notificationSignature?: string; }
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CURSOR=/^(0|[1-9]\d{0,18})$/;

/** Authenticated event invalidations; clients fetch content through the existing HTTP API. */
export function startCommunicationRealtime(server: Server, db: Database, auth: AuthService, options: { typingBus?: TypingBus } = {}) {
 const wss = new WebSocketServer({ noServer:true, maxPayload:8192 });
 const clients=new Set<ClientState>();
 const upgrade=(request:IncomingMessage,socket:import('node:stream').Duplex,head:Buffer)=>{
  if (request.url?.split('?')[0] !== '/v1/communication/realtime') return;
  wss.handleUpgrade(request,socket,head,ws=>wss.emit('connection',ws,request));
 };
 server.on('upgrade',upgrade);
 const permitted=async(actor:string,id:string)=>{
  const rows=await db.$queryRaw<{ok:boolean}[]>`SELECT labassist_student.communication_active_member(${actor}::uuid,${id}::uuid) AS ok`;
  return rows[0]?.ok===true;
 };
 const send=(ws:WebSocket,data:unknown)=>{if(ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify(data));};
 const tick=async(client:ClientState)=>{
  if(client.polling || client.socket.readyState!==WebSocket.OPEN) return;
  client.polling=true;
  try {
   const session=await auth.authenticate(client.token);
   if(session.account.id!==client.actor) throw new Error('Session changed');
   const events=await db.$queryRaw<{id:string;conversation_id:string;kind:string;subject_id:string|null}[]>`SELECT e.id::text,e.conversation_id,e.kind,e.subject_id FROM labassist_student.communication_events e
    WHERE e.id>${client.cursor}::bigint AND e.created_txid < txid_snapshot_xmin(txid_current_snapshot()) AND (e.private_account_id IS NULL OR e.private_account_id=${client.actor}::uuid)
    AND (labassist_student.communication_active_member(${client.actor}::uuid,e.conversation_id) OR (e.kind='membership' AND e.subject_id=${client.actor}::uuid)) ORDER BY e.id LIMIT 200`;
   // Send only an invalidation; notification contents still require the authorized HTTP API.
   const inbox=await db.$queryRaw<{signature:string}[]>`SELECT md5(COALESCE(string_agg(i.event_id::text, ',' ORDER BY i.event_id), '')) AS signature FROM labassist_student.notification_inbox i WHERE i.recipient_id=${client.actor}::uuid AND i.read_at IS NULL AND i.dismissed_at IS NULL`;
   const signature=inbox[0]?.signature;
   if(signature !== undefined && signature !== client.notificationSignature) { client.notificationSignature=signature; send(client.socket,{type:'notifications'}); }
   for(const event of events){
    client.cursor=BigInt(event.id);
    const allowed=await permitted(client.actor,event.conversation_id);
    if(!allowed) {
     client.subscriptions.delete(event.conversation_id);
     if(event.kind!=='membership' || event.subject_id!==client.actor) continue;
    }
    send(client.socket,{type:'change',id:event.id,conversationId:event.conversation_id,kind:event.kind,subjectId:event.subject_id});
   }
  } catch { client.socket.close(1008,'Session unavailable'); }
  finally { client.polling=false; }
 };
 const timer=setInterval(()=>{for(const client of clients) void tick(client);},1000); timer.unref();
 const origin=randomUUID();
 const fanOutTyping=async(source:ClientState|undefined,conversationId:string,accountId:string,active:boolean)=>{
  for(const other of clients) if(other!==source && other.subscriptions.has(conversationId)) {
   try { const target=await auth.authenticate(other.token); if(target.account.id===other.actor && await permitted(other.actor,conversationId)) send(other.socket,{type:'typing',conversationId,accountId,active}); }
   catch { other.socket.close(1008,'Session unavailable'); }
  }
 };
 const typingBus=options.typingBus ?? createTypingBus(db);
 typingBus.listen(frame=>{ if(frame.origin!==origin) void fanOutTyping(undefined,frame.conversationId,frame.accountId,frame.active).catch(()=>undefined); });
 wss.on('connection',(socket:WebSocket)=>{
  let client:ClientState|undefined, authenticating=false;
  const deadline=setTimeout(()=>{if(!client) socket.close(1008,'Authentication required');},10000);deadline.unref();
  socket.on('message',(data,isBinary)=>{void (async()=>{
   if(isBinary) return socket.close(1003,'Text required');
   let msg:Record<string,unknown>;try{msg=JSON.parse(data.toString()) as Record<string,unknown>;}catch{return socket.close(1007,'Invalid JSON');}
   if(!client){
    if(authenticating || msg.type!=='auth' || typeof msg.token!=='string' || (msg.cursor!==undefined && (typeof msg.cursor!=='string'||!CURSOR.test(msg.cursor)||BigInt(msg.cursor)>9223372036854775807n))) return socket.close(1008,'Invalid authentication');
    authenticating=true;
    try{
     const session=await auth.authenticate(msg.token);
     const head=await db.$queryRaw<{id:string}[]>`SELECT COALESCE(max(id),0)::text AS id FROM labassist_student.communication_events WHERE created_txid < txid_snapshot_xmin(txid_current_snapshot())`;
     const current=BigInt(head[0].id), cursor=msg.cursor===undefined?current:BigInt(msg.cursor as string);
     if(cursor>current) throw new Error('Invalid cursor');
     client={socket,token:msg.token,actor:session.account.id,cursor,subscriptions:new Set(),polling:false,lastTyping:0};clients.add(client);clearTimeout(deadline);
     send(socket,{type:'ready',cursor:cursor.toString()});void tick(client);
    }catch{socket.close(1008,'Authentication failed');}return;
   }
   const current=client;
   if(msg.type==='subscribe' || msg.type==='unsubscribe'){
    if(typeof msg.conversationId!=='string'||!UUID.test(msg.conversationId)) return socket.close(1008,'Invalid conversation');
    if(msg.type==='unsubscribe'){current.subscriptions.delete(msg.conversationId);return;}
    if(current.subscriptions.size>=100 && !current.subscriptions.has(msg.conversationId)) return socket.close(1008,'Subscription limit');
    if(!(await permitted(current.actor,msg.conversationId))) return send(socket,{type:'denied',conversationId:msg.conversationId});
    current.subscriptions.add(msg.conversationId);return send(socket,{type:'subscribed',conversationId:msg.conversationId});
   }
   if(msg.type==='typing'){
    if(Date.now()-current.lastTyping<200) return; current.lastTyping=Date.now();
    if(typeof msg.conversationId!=='string'||!UUID.test(msg.conversationId)||typeof msg.active!=='boolean'||!current.subscriptions.has(msg.conversationId)||!(await permitted(current.actor,msg.conversationId))) return;
    const session=await auth.authenticate(current.token);if(session.account.id!==current.actor) return socket.close(1008,'Session unavailable');
    await fanOutTyping(current,msg.conversationId,current.actor,msg.active);
    // Other API processes receive the same ephemeral frame through PostgreSQL NOTIFY; nothing is persisted.
    void typingBus.publish({origin,conversationId:msg.conversationId,accountId:current.actor,active:msg.active});
   }
  })().catch(()=>socket.close(1011,'Communication unavailable'));});
  socket.on('close',()=>{clearTimeout(deadline);if(client)clients.delete(client);});
 });
 return {close:()=>{clearInterval(timer);typingBus.close();server.off('upgrade',upgrade);for(const client of clients)client.socket.close(1001,'Server shutdown');wss.close();}};
}
