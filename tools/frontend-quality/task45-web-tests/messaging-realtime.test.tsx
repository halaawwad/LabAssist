import { afterEach, expect, it, vi } from 'vitest'
import { MessagingRealtime } from '../../../shared/messaging/realtime'
class FakeSocket {
  static OPEN=1; static instances: FakeSocket[]=[]; readyState=1; sent: any[]=[]
  onopen: (()=>void)|null=null; onmessage: ((event:{data:string})=>void)|null=null; onclose: ((event:{code:number})=>void)|null=null; onerror: (()=>void)|null=null
  constructor(public url:string) { FakeSocket.instances.push(this) }
  send(value:string) { this.sent.push(JSON.parse(value)) }
  close() { this.readyState=3 }
  message(value:object) { this.onmessage?.({data:JSON.stringify(value)}) }
}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();FakeSocket.instances=[]})
it('authenticates, reconnects with a cursor and ignores replayed duplicates',async()=>{
 vi.useFakeTimers();vi.stubGlobal('WebSocket',FakeSocket)
 const received:any[]=[], credentials={getAccessToken:async()=>'token',refreshAccess:async()=>null}
 const client=new MessagingRealtime('http://localhost/v1',credentials,e=>received.push(e));client.start();await Promise.resolve();await Promise.resolve();
 const first=FakeSocket.instances[0];first.onopen?.();expect(first.sent[0]).toEqual({type:'auth',token:'token'});first.message({type:'ready',cursor:'0'});
 const change={type:'change',id:'7',conversationId:'chat',kind:'message',subjectId:'m'};first.message(change);first.message(change);
 expect(received.filter(x=>x.type==='change')).toHaveLength(1);
 first.onclose?.({code:1006});await vi.advanceTimersByTimeAsync(500);const second=FakeSocket.instances[1];second.onopen?.();
 expect(second.sent[0]).toEqual({type:'auth',token:'token',cursor:'7'});second.message({type:'ready',cursor:'7'});second.message(change);
 expect(received.filter(x=>x.type==='change')).toHaveLength(1);client.stop();
});
it('delivers notification invalidations after authentication without changing the message cursor',async()=>{
 vi.stubGlobal('WebSocket',FakeSocket)
 const received:any[]=[], client=new MessagingRealtime('http://localhost/v1',{getAccessToken:async()=>'token',refreshAccess:async()=>null},e=>received.push(e));
 client.start();await Promise.resolve();await Promise.resolve();
 const socket=FakeSocket.instances[0];socket.onopen?.();socket.message({type:'ready',cursor:'5'});socket.message({type:'notifications'});
 expect(received).toContainEqual({type:'notifications'});client.stop();
});
