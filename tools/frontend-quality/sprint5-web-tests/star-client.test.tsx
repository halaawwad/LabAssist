import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useMessaging, type MessagingClient } from '../../../shared/messaging/useMessaging';
vi.mock('../../../shared/messaging/realtime', () => ({MessagingRealtime: class { start() {} stop() {} subscribe() {} unsubscribe() {} typing() {} }}));
afterEach(cleanup);
it('refreshes persistent stars across clients and leaves state unchanged on failure', async () => {
 let starred=false, fail=false;
 const client:MessagingClient = {
  getCurrentAccount:async()=>({id:'me'}), getAccessToken:async()=> 'token',
  authorizedRequest:async <T,>(path:string,method?:string):Promise<T> => {
   if(path==='/communication/self') return {} as T;
   if(path==='/communication/conversations') return [{id:'chat',kind:'DIRECT',name:'',peerName:'Peer',unread:0}] as T;
   if(path==='/communication/direct/chat/messages') return [{id:'m',senderId:'me',body:'hello',createdAt:'2026-01-01',sequence:'1',starred,attachments:[],reactions:[],readByAccountIds:[]}] as T;
   if(path==='/communication/starred-messages') return (starred?[{id:'m',conversationId:'chat',senderId:'me',createdAt:'2026-01-01',body:'hello'}]:[]) as T;
   if(path.endsWith('/files') || path.endsWith('/pins')) return [] as T;
   if(path.endsWith('/star')) { if(fail) throw Error('offline'); starred=method==='PUT'; return {} as T; }
   return {} as T;
  }
 };
 const web=renderHook(()=>useMessaging({client,base:'',initialConversation:'chat'}));
 const mobile=renderHook(()=>useMessaging({client,base:'',initialConversation:'chat'}));
 await waitFor(()=>expect(web.result.current.messages).toHaveLength(1));
 await waitFor(()=>expect(mobile.result.current.messages).toHaveLength(1));
 await act(async()=>{await web.result.current.toggleStar(web.result.current.messages[0]!);});
 expect(web.result.current.messages[0]?.starred).toBe(true);
 await act(async()=>{await mobile.result.current.reload();});
 expect(mobile.result.current.messages[0]?.starred).toBe(true);
 fail=true;
 await act(async()=>{await mobile.result.current.toggleStar(mobile.result.current.messages[0]!);});
 expect(mobile.result.current.error).toContain('Unable to update');
 expect(mobile.result.current.messages[0]?.starred).toBe(true);
 fail=false;
 await act(async()=>{await mobile.result.current.toggleStar(mobile.result.current.messages[0]!); await web.result.current.reload();});
 expect(web.result.current.messages[0]?.starred).toBe(false);
 web.unmount();
 const restarted=renderHook(()=>useMessaging({client,base:'',initialConversation:'chat'}));
 await waitFor(()=>expect(restarted.result.current.messages).toHaveLength(1));
 expect(restarted.result.current.messages[0]?.starred).toBe(false);
});
