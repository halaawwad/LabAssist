import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn(), changed: vi.fn(), pick:vi.fn() }))
vi.mock('@/features/auth/client', () => ({ apiUrl: 'http://localhost/v1', authClient: { authorizedRequest: state.request, getCurrentAccount: async () => ({ id: 'self' }),getAccessToken:async()=> 'token' } }))
vi.mock('../../../shared/messaging/realtime', () => ({ MessagingRealtime: class { start() {} stop() {} subscribe() {} unsubscribe() {} typing() {} } }))
vi.mock('@/features/shared/notificationInbox', () => ({ notificationsChanged: state.changed }))
vi.mock('../../../mobile/src/native/MessageVoice', () => ({ VoiceComposer: () => null, VoicePlayback: () => null }))
vi.mock('expo-document-picker', () => ({ getDocumentAsync: state.pick }))
vi.mock('@/components', () => ({ AppText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => <button onClick={onPress} disabled={disabled}>{title}</button> }))
vi.mock('@/components/MobileKit', () => ({ useCopy: () => (en: string) => en, Panel: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/MobileInput', () => ({ MobileInput: ({ value, onChangeText, accessibilityLabel }: { value: string; onChangeText: (s: string) => void; accessibilityLabel:string }) => <input aria-label={accessibilityLabel} value={value} onChange={e => onChangeText(e.target.value)} /> }))
vi.mock('@/components/MessageBubble', () => ({ MessageBubble: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/ConversationUI', () => ({ ConversationComposer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationComposerRow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, ConversationInboxRow: ({ name, unread, onPress }: { name: string; unread: number; onPress: () => void }) => <button onClick={onPress}>{name} {unread}</button> }))
import { LiveMessages } from '../../../mobile/src/native/LiveMessages'
beforeEach(() => { state.request.mockReset(); state.changed.mockClear(); state.pick.mockResolvedValue({canceled:true}); (globalThis as any).__task45params = {}; state.request.mockImplementation(async (path: string) => path === '/communication/conversations' ? [{ id: 'chat', kind: 'DIRECT', name: '', peerName: 'Peer', unread: 1, peerRole: 'STUDENT', lastMessage: 'Hello' }] : path === '/communication/direct/chat/messages' ? [{ id: 'm', body: 'Hello', senderId: 'peer', createdAt: '2026-01-01', reactions:[],readByAccountIds:[] }] : path === '/communication/request-id' ? { id: 'request' } : {}) })
afterEach(cleanup)
it('manager reviews and sends the editable reminder', async () => { (globalThis as any).__task45params = { chat: 'chat', draft: 'Please return the Wire Cutter' }; render(<LiveMessages />); await screen.findByText('Hello'); const input = screen.getByLabelText('Message') as HTMLInputElement; expect(input.value).toContain('Wire Cutter'); fireEvent.change(input, { target: { value: 'Please return it tomorrow' } }); fireEvent.click(screen.getByRole('button', { name: 'Send' })); await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/direct/chat/messages', 'POST', { requestId: 'request', body: 'Please return it tomorrow' })) })
it('student opens an unread conversation and sends a reply', async () => { render(<LiveMessages />); fireEvent.click(await screen.findByRole('button', { name: 'Peer 1' })); await screen.findByText('Hello'); expect(state.changed).toHaveBeenCalled(); fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'I will return it' } }); fireEvent.click(screen.getByRole('button', { name: 'Send' })); await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/direct/chat/messages', 'POST', { requestId: 'request', body: 'I will return it' })) })
it('opens and sends a real group conversation', async () => {
 state.request.mockImplementation(async (path:string) => path==='/communication/conversations' ? [{id:'group',kind:'GROUP',name:'Project Team',peerName:null,unread:0,lastMessage:null}] : path==='/communication/groups/group/messages' ? [] : path==='/communication/request-id' ? {id:'request'} : {})
 render(<LiveMessages />); fireEvent.click(await screen.findByRole('button',{name:'Project Team 0'}));
 fireEvent.change(screen.getByLabelText('Message'),{target:{value:'Team update'}});fireEvent.click(screen.getByRole('button',{name:'Send'}));
 await waitFor(()=>expect(state.request).toHaveBeenCalledWith('/communication/groups/group/messages','POST',{requestId:'request',body:'Team update'}));
})
it('selects and removes a draft attachment', async () => {
 state.pick.mockResolvedValue({canceled:false,assets:[{uri:'file:///note.txt',name:'note.txt',size:4,mimeType:'text/plain'}]})
 ;(globalThis as any).__task45params = {chat:'chat'}
 render(<LiveMessages />); await screen.findByText('Hello')
 fireEvent.click(screen.getByRole('button',{name:'Attach files'}))
 fireEvent.click(await screen.findByRole('button',{name:'Remove note.txt'}))
 expect(screen.queryByRole('button',{name:'Remove note.txt'})).toBeNull()
})
it('opens an authorized image attachment in the preview',async()=>{
 const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue({ok:true,blob:async()=>({arrayBuffer:async()=>new Uint8Array([1]).buffer})} as Response)
 try {
  state.request.mockImplementation(async(path:string)=>path==='/communication/conversations'?[{id:'chat',kind:'DIRECT',name:'',peerName:'Peer',unread:0}]:path==='/communication/direct/chat/messages'?[{id:'m',body:'Photo',senderId:'peer',createdAt:'2026-01-01',reactions:[],readByAccountIds:[],attachments:[{fileId:'f',name:'photo.png',mimeType:'image/png',kind:'FILE'}]}]:{})
  ;(globalThis as any).__task45params={chat:'chat'}
  render(<LiveMessages />)
  fireEvent.click(await screen.findByRole('button',{name:'Open photo.png'}))
  await screen.findByRole('button',{name:'Close preview'})
  expect(fetchMock).toHaveBeenCalledWith('http://localhost/v1/communication/conversations/chat/files/f',expect.objectContaining({headers:{Authorization:'Bearer token'}}))
 }finally{fetchMock.mockRestore()}
})
it('shows the empty inbox and retries a failed load', async () => {
 let attempts = 0
 state.request.mockImplementation(async () => { if (++attempts === 1) throw new Error('offline'); return [] })
 render(<LiveMessages />); await screen.findByText('Could not update messages.'); fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
 expect(await screen.findByText('No conversations.')).toBeTruthy()
})
it('preserves the draft and request id after an uncertain send failure', async () => {
 let attempts = 0
 state.request.mockImplementation(async (path: string, method?: string) => {
   if (method === 'POST') { if (++attempts === 1) throw new Error('offline'); return {} }
   return path === '/communication/conversations' ? [{ id: 'chat', kind: 'DIRECT', name: '', peerName: 'Peer', unread: 0, peerRole: 'STUDENT', lastMessage: null }] : path === '/communication/direct/chat/messages' ? [] : { id: 'request' }
 })
 ;(globalThis as any).__task45params = { chat: 'chat', draft: 'Please return it' }
 render(<LiveMessages />); await screen.findByText('Peer'); fireEvent.click(screen.getByRole('button', { name: 'Send' }))
 await screen.findByText('Could not update messages.')
 expect((screen.getByLabelText('Message') as HTMLInputElement).value).toBe('Please return it')
 fireEvent.click(screen.getByRole('button', { name: 'Send' }))
 await waitFor(() => expect(state.request.mock.calls.filter(c => c[1] === 'POST')).toHaveLength(2))
 expect(state.request.mock.calls.filter(c => c[0] === '/communication/request-id')).toHaveLength(1)
 fireEvent.click(screen.getByRole('button', { name: 'Back' }))
})
