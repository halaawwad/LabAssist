import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const data = vi.hoisted(() => ({ request:vi.fn(), reload:vi.fn(), workspace:null as any, act:null as any }));
vi.mock('@/features/auth/client', () => ({ apiUrl:'http://localhost/v1', authClient:{getCurrentAccount:async()=>({id:'me',fullName:'Actual Student',role:'STUDENT'}),getAccessToken:async()=>'token',authorizedRequest:data.request} }));
vi.mock('@/components/MobileKit', () => ({ useCopy:()=> (en:string)=>en }));
vi.mock('@/state/WorkspaceProvider', () => ({ WorkspaceOverride:({state,act,children}:any)=>{data.workspace=state;data.act=act;return <>{children}</>} }));
vi.mock('../../../mobile/src/native/MessagesScreen', () => ({ NativeMessages:()=> <button onClick={()=>void data.act({type:'message.send',threadId:'chat',body:'A real reply'})}>Send test reply</button> }));
vi.mock('../../../mobile/src/native/VoiceNoteButton', () => ({ VoiceNoteButton:()=>null }));
vi.mock('../../../shared/messaging/useMessaging', () => ({ useMessaging:()=>({
  account:'me', active:'chat', threads:[{id:'chat',kind:'DIRECT',name:'Peer',peerId:'peer',peerName:'Peer Person',peerRole:'SUPERVISOR',unread:0}],
  messages:[{id:'message',senderId:'peer',body:'Hello',createdAt:'2026-01-01T00:00:00Z',readByAccountIds:[],attachments:[{fileId:'one',name:'one.pdf',mimeType:'application/pdf',kind:'FILE'},{fileId:'two',name:'two.txt',mimeType:'text/plain',kind:'FILE'}],reactions:[]}],
  members:[], pins:[], current:{kind:'DIRECT'}, readOnly:false, searchUsers:async()=>[], reload:data.reload,
  open:vi.fn(), openUser:vi.fn(), rename:vi.fn(), react:vi.fn(), togglePin:vi.fn(), remove:vi.fn(), forward:vi.fn(), mute:vi.fn(), leave:vi.fn(), addMember:vi.fn(), removeMember:vi.fn(), createGroup:vi.fn(), setError:vi.fn()
}) }));
import { LiveNativeMessages } from '../../../mobile/src/native/LiveNativeMessages';
afterEach(()=>{cleanup();vi.clearAllMocks()});
it('maps real account and message identities into the restored screen and sends through the direct API',async()=>{
  data.request.mockImplementation(async (path:string)=>path==='/communication/request-id'?{id:'request'}:{});
  render(<LiveNativeMessages />);
  fireEvent.click(await screen.findByRole('button',{name:'Send test reply'}));
  await waitFor(()=>expect(data.request).toHaveBeenCalledWith('/communication/direct/chat/messages','POST',{requestId:'request',body:'A real reply'}));
  expect(data.workspace.users.find((u:any)=>u.id==='me').name).toBe('Actual Student');
  expect(data.workspace.users.find((u:any)=>u.id==='peer').name).toBe('Peer Person');
  expect(data.workspace.messages.find((m:any)=>m.id==='message').body).toBe('Hello');
  expect(data.workspace.messages.find((m:any)=>m.id==='message').attachments.map((a:any)=>a.name)).toEqual(['one.pdf','two.txt']);
  expect(data.reload).toHaveBeenCalled();
});
it('uploads each selected attachment and sends all file IDs in one message',async()=>{
  let next=0;
  data.request.mockImplementation(async (path:string)=>path==='/communication/request-id'?{id:'request'}:{});
  vi.stubGlobal('FormData',class { append() {} });
  const fetchSpy=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>({ok:true,json:async()=>({id:`file-${++next}`})}) as any);
  try {
    render(<LiveNativeMessages />);
    await screen.findByRole('button',{name:'Send test reply'});
    const attachments=[{uri:'file:a',name:'a.pdf',mime:'application/pdf'},{uri:'file:b',name:'b.txt',mime:'text/plain'}];
    expect(await data.act({type:'message.send',threadId:'chat',body:'Files',attachments})).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(data.request).toHaveBeenCalledWith('/communication/conversations/chat/files/messages','POST',{requestId:'request',files:['file-1','file-2'],body:'Files'});
  } finally { fetchSpy.mockRestore(); vi.unstubAllGlobals(); }
});
