import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../../../shared/messaging/realtime', () => ({ MessagingRealtime: class { start() {} stop() {} subscribe() {} unsubscribe() {} typing() {} } }));
import { useMessaging } from '../../../shared/messaging/useMessaging';
const request=vi.fn(async (path:string) => path === '/communication/conversations' ? [{id:'old',kind:'PROJECT',name:'Legacy',unread:0},{id:'team',kind:'GROUP',name:'Team',unread:0}] : []);
const client={authorizedRequest:request as any,getCurrentAccount:async()=>({id:'me'}),getAccessToken:async()=>null};
function Inbox({initial=''}:{initial?:string}) { const chat=useMessaging({client,base:'http://localhost/v1',initialConversation:initial});return <div>{chat.threads.map(t=><span key={t.id}>{t.name}</span>)}</div> }
afterEach(cleanup);
it('hides project history in the inbox without losing an explicit project link', async()=>{
 const first=render(<Inbox/>);await screen.findByText('Team');expect(screen.queryByText('Legacy')).toBeNull();first.unmount();
 render(<Inbox initial="old"/>);expect(await screen.findByText('Legacy')).toBeTruthy();expect(request).toHaveBeenCalledWith('/communication/projects/old/messages');
});
