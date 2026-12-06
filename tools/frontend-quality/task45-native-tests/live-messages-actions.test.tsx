import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
// Sprint 5 mobile messaging: directory search, groups, conversation tools, message actions, attachments, voice and realtime.
const state = vi.hoisted(() => ({ request: vi.fn(), changed: vi.fn(), pick: vi.fn(), token: vi.fn(async () => 'token' as string | null), copy: vi.fn(async () => true), share: vi.fn(async () => {}), rt: null as null | { emit: (e: unknown) => void; typing: ReturnType<typeof vi.fn>; subscribe: ReturnType<typeof vi.fn> } }))
vi.mock('@/features/auth/client', () => ({ apiUrl: 'http://localhost/v1', authClient: { authorizedRequest: state.request, getCurrentAccount: async () => ({ id: 'self' }), getAccessToken: state.token } }))
vi.mock('../../../shared/messaging/realtime', () => ({ MessagingRealtime: class {
  typing = vi.fn(); subscribe = vi.fn()
  constructor(_u: string, _c: unknown, private cb: (e: unknown) => void) { state.rt = { emit: (e) => this.cb(e), typing: this.typing, subscribe: this.subscribe } }
  start() {} stop() {} unsubscribe() {}
} }))
vi.mock('@/features/shared/notificationInbox', () => ({ notificationsChanged: state.changed }))
vi.mock('../../../mobile/src/native/MessageVoice', () => ({
  VoiceComposer: ({ onVoice, onRecording, onError }: { onVoice: (v: unknown) => void; onRecording: (r: boolean) => void; onError: () => void }) => <span><button onClick={() => onVoice({ uri: 'blob:voice', durationMs: 1500 })}>Use voice</button><button onClick={() => onRecording(true)}>Start rec</button><button onClick={() => onRecording(false)}>Stop rec</button><button onClick={onError}>Voice error</button></span>,
  VoicePlayback: ({ uri }: { uri: string }) => <span>Playback {uri}</span>,
}))
vi.mock('expo-document-picker', () => ({ getDocumentAsync: state.pick }))
vi.mock('./device-modules', () => ({ Paths: { cache: 'cache' }, File: class { uri = 'file://preview'; create() {} write() {} delete() {} }, WebView: () => <div>PDF preview</div>, setStringAsync: state.copy, shareAsync: state.share }))
vi.mock('@/components', () => ({ AppText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => <button onClick={onPress} disabled={disabled}>{title}</button> }))
vi.mock('@/components/MobileKit', () => ({ useCopy: () => (en: string) => en, Panel: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/MobileInput', () => ({ MobileInput: ({ value, onChangeText, accessibilityLabel }: { value: string; onChangeText: (s: string) => void; accessibilityLabel: string }) => <input aria-label={accessibilityLabel} value={value} onChange={e => onChangeText(e.target.value)} /> }))
vi.mock('@/components/MessageBubble', () => ({ MessageBubble: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/ConversationUI', () => ({ ConversationComposer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationComposerRow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, ConversationInboxRow: ({ name, unread, preview, onPress }: { name: string; unread: number; preview?: string; onPress: () => void }) => <button onClick={onPress}>{name} {unread}{preview ? ` ${preview}` : ''}</button> }))
import { Platform } from 'react-native'
import { LiveMessages } from '../../../mobile/src/native/LiveMessages'

const threads = [
  { id: 'chat', kind: 'DIRECT', name: '', peerName: 'Peer', peerRole: 'STUDENT', unread: 2, lastMessage: 'Hello' },
  { id: 'group', kind: 'GROUP', name: 'Robot Team', peerName: null, peerRole: null, unread: 0, lastMessage: null },
  { id: 'project', kind: 'PROJECT', name: 'Project Robot', peerName: null, peerRole: null, unread: 0, lastMessage: 'Kickoff' },
]
const history = [
  { id: 'm2', senderId: 'self', body: 'Mine', deletedForEveryone: false, createdAt: '2026-01-02', edited: true, forwarded: true, reactions: [{ accountId: 'peer', reaction: '\u{1F44D}' }], readByAccountIds: ['peer'], attachments: [{ fileId: 'v', name: 'voice.m4a', mimeType: 'audio/mp4', kind: 'VOICE' }] },
  { id: 'm1', senderId: 'peer', body: 'Hello', deletedForEveryone: false, createdAt: '2026-01-01', edited: false, forwarded: false, reactions: [], readByAccountIds: [], attachments: [{ fileId: 'd', name: 'doc.pdf', mimeType: 'application/pdf', kind: 'FILE' }] },
  { id: 'm0', senderId: 'peer', body: null, deletedForEveryone: true, createdAt: '2026-01-01', edited: false, forwarded: false, reactions: [], readByAccountIds: [], attachments: [] },
]
const members = [{ id: 'self', fullName: 'Me Myself', role: 'STUDENT', accountNumber: '1' }, { id: 'peer', fullName: 'Peer Person', role: 'STUDENT', accountNumber: '2' }]
const routes = (path: string, method?: string) => {
  if (path === '/communication/conversations') return threads
  if (/^\/communication\/(direct|groups|projects)\/\w+\/messages$/.test(path) && !method) return [...history]
  if (path === '/communication/request-id') return { id: 'request' }
  if (path.startsWith('/communication/users')) return [{ id: 'u1', fullName: 'Una Student', role: 'STUDENT', accountNumber: '123' }, { id: 'u2', fullName: 'Sam Supervisor', role: 'SUPERVISOR', accountNumber: null }]
  if (path === '/communication/direct' && method === 'POST') return { id: 'chat' }
  if (path === '/communication/groups' && method === 'POST') return { id: 'group' }
  if (path.endsWith('/members') && !method) return members
  if (path.endsWith('/files') && !method) return [{ fileId: 'img', messageId: 'm1', name: 'photo.png', mime: 'image/png' }]
  if (path.endsWith('/pins')) return [{ messageId: 'm1' }]
  if (path.includes('/search?q=')) return [{ id: 'm1', body: 'Hello found' }]
  return {}
}
const calls = (path: string, method?: string) => state.request.mock.calls.filter(c => c[0] === path && (method === undefined || c[1] === method))
const open = async (params: Record<string, string>) => { (globalThis as any).__task45params = params; render(<LiveMessages />) }
let fetchMock: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  state.request.mockReset(); state.request.mockImplementation(async (p: string, m?: string) => routes(p, m)); state.changed.mockClear(); state.copy.mockClear(); state.share.mockClear()
  state.token.mockReset(); state.token.mockResolvedValue('token'); state.pick.mockReset(); state.pick.mockResolvedValue({ canceled: true })
  ;(Platform as { OS: string }).OS = 'ios'
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => String(url) === 'blob:voice'
    ? ({ ok: true, blob: async () => new Blob(['v'], { type: 'audio/ogg;codecs=opus' }) } as Response)
    : ({ ok: true, json: async () => ({ id: `uploaded-${Math.random().toString(36).slice(2, 6)}` }), blob: async () => ({ arrayBuffer: async () => new Uint8Array([1]).buffer }) } as unknown as Response))
})
afterEach(() => { cleanup(); fetchMock.mockRestore(); (Platform as { OS: string }).OS = 'ios' })

it('searches the directory, opens a direct chat and creates a group from selected people', async () => {
  await open({})
  fireEvent.click(await screen.findByRole('button', { name: 'Find people / create group' }))
  fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 'Una' } })
  fireEvent.click(screen.getByRole('button', { name: 'My Supervisors' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/users?filter=my-supervisors&q=Una'))
  expect(await screen.findByText(/Una Student 0 STUDENT - 123/)).toBeTruthy()
  const selects = screen.getAllByRole('button', { name: 'Select' })
  fireEvent.click(selects[0]!); fireEvent.click(selects[1]!)
  fireEvent.click(screen.getAllByRole('button', { name: 'Selected' })[1]!)
  expect(screen.getAllByRole('button', { name: 'Selected' })).toHaveLength(1)
  fireEvent.change(screen.getByLabelText('Group name'), { target: { value: ' Lab buddies ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create group' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/groups', 'POST', { name: 'Lab buddies', members: ['u1'] }))
  fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
  fireEvent.click(screen.getByRole('button', { name: 'Find people / create group' }))
  fireEvent.click(await screen.findByRole('button', { name: /Sam Supervisor 0 SUPERVISOR/ }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/direct', 'POST', { peerId: 'u2' }))
  expect((await screen.findAllByText('Peer')).length).toBeGreaterThan(0)
})

it('filters the inbox and shows a directory error', async () => {
  state.request.mockImplementation(async (p: string, m?: string) => { if (p.startsWith('/communication/users')) throw new Error('down'); return routes(p, m) })
  await open({})
  await screen.findByRole('button', { name: /Peer 2 Hello/ })
  fireEvent.click(screen.getByRole('button', { name: 'Groups' }))
  expect(screen.queryByRole('button', { name: /Peer 2/ })).toBeNull(); expect(screen.getByRole('button', { name: /Robot Team 0/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Individual' })); expect(screen.getByRole('button', { name: /Peer 2/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Unread' })); expect(screen.queryByRole('button', { name: /Robot Team/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Find people / create group' }))
  expect(await screen.findByText('Could not update messages.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Close search' }))
})

it('runs every message action, forwards, edits and replies', async () => {
  await open({ chat: 'chat' })
  expect(await screen.findByText('Message deleted')).toBeTruthy()
  expect(screen.getByText(/Forwarded - Edited -/)).toBeTruthy(); expect(screen.getByText('Seen by Peer')).toBeTruthy(); expect(screen.getByText('\u{1F44D}')).toBeTruthy()
  expect(state.request).toHaveBeenCalledWith('/communication/conversations/chat/read', 'POST', { messageId: 'm2' })
  expect(state.changed).toHaveBeenCalled()
  const actionFor = (index: number) => fireEvent.click(screen.getAllByRole('button', { name: 'Actions' })[index]!)
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Copy' })); await waitFor(() => expect(state.copy).toHaveBeenCalledWith('Hello'))
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: '\u{1F44D}' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/conversations/chat/messages/m1/reaction', 'PUT', { reaction: '\u{1F44D}' }))
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Remove reaction' }))
  await waitFor(() => expect(calls('/communication/conversations/chat/messages/m1/reaction', 'DELETE')).toHaveLength(1))
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Pin' }))
  await waitFor(() => expect(calls('/communication/conversations/chat/messages/m1/pin', 'PUT')).toHaveLength(1))
  expect(await screen.findByText(/Pinned -/)).toBeTruthy()
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Unpin' }))
  await waitFor(() => expect(calls('/communication/conversations/chat/messages/m1/pin', 'DELETE')).toHaveLength(1))
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Delete for me' }))
  await waitFor(() => expect(calls('/communication/conversations/chat/messages/m1', 'DELETE')).toHaveLength(1))
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Forward to Robot Team' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/conversations/group/forwards', 'POST', { requestId: 'request', sourceMessageId: 'm1' }))
  actionFor(1); fireEvent.click(screen.getByRole('button', { name: 'Delete for everyone' }))
  await waitFor(() => expect(calls('/communication/conversations/chat/messages/m2/everyone', 'DELETE')).toHaveLength(1))
  actionFor(1); actionFor(1); expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull()
  actionFor(1); fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByText('Editing: Mine')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Mine, edited' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/conversations/chat/messages/m2', 'PATCH', { body: 'Mine, edited' }))
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
  expect(screen.getByText('Replying to: Hello')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); expect(screen.queryByText(/Replying to/)).toBeNull()
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Answer' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/conversations/chat/replies', 'POST', { requestId: 'request', body: 'Answer', replyToId: 'm1' }))
  state.copy.mockRejectedValueOnce(new Error('denied'))
  actionFor(0); fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  expect(await screen.findByText('Could not update messages.')).toBeTruthy()
})

it('uses conversation tools: search, pins, mute, media, members, rename, add, remove and leave', async () => {
  await open({ chat: 'group' })
  expect(await screen.findByText('Robot Team')).toBeTruthy()
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/groups/group/members'))
  fireEvent.change(screen.getByLabelText('Search messages'), { target: { value: 'found' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(await screen.findByText('Hello found')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Close results' }))
  fireEvent.change(screen.getByLabelText('Search messages'), { target: { value: ' ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  fireEvent.click(screen.getByRole('button', { name: 'Pins' }))
  expect(await screen.findByText(/Pinned -/)).toBeTruthy()
  for (const name of ['Mute 8h', 'Mute 1w', 'Mute indefinite', 'Unmute']) fireEvent.click(screen.getByRole('button', { name }))
  await waitFor(() => expect(calls('/communication/conversations/group/mute', 'PUT').map(c => c[2])).toEqual([{ duration: '8h' }, { duration: '1w' }, { duration: 'indefinite' }, { duration: 'off' }]))
  fireEvent.click(screen.getByRole('button', { name: 'Media & Files' }))
  fireEvent.click(await screen.findByRole('button', { name: 'photo.png' }))
  expect(await screen.findByRole('button', { name: 'Close preview' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Close preview' }))
  fireEvent.click(screen.getByRole('button', { name: 'Members' }))
  expect(await screen.findByText('Me Myself - STUDENT')).toBeTruthy()
  fireEvent.change(await screen.findByLabelText('Rename group'), { target: { value: 'Robot Crew' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/groups/group', 'PATCH', { name: 'Robot Crew' }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]!)
  await waitFor(() => expect(calls('/communication/groups/group/members/peer', 'DELETE')).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: 'Add members' }))
  fireEvent.change(screen.getByLabelText('Find a member'), { target: { value: 'Una' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Add Una Student' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/groups/group/members', 'POST', { accountId: 'u1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close people search' }))
  fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
  await waitFor(() => expect(calls('/communication/groups/group/leave', 'POST')).toHaveLength(1))
  expect(await screen.findByRole('button', { name: 'Find people / create group' })).toBeTruthy()
})

it('keeps project conversations read-only and reacts to realtime events and typing', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    await open({ chat: 'project' })
    expect(await screen.findByText('Project Robot')).toBeTruthy()
    expect(state.request).toHaveBeenCalledWith('/communication/projects/project/messages')
    expect(screen.queryByLabelText('Message')).toBeNull(); expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull()
    act(() => state.rt!.emit({ type: 'state', connected: false })); expect(screen.getByText('Reconnecting...')).toBeTruthy()
    act(() => state.rt!.emit({ type: 'state', connected: true })); expect(screen.queryByText('Reconnecting...')).toBeNull()
    act(() => state.rt!.emit({ type: 'typing', active: true })); expect(screen.getAllByText('Typing...').length).toBeGreaterThan(0)
    const before = calls('/communication/conversations').length
    act(() => state.rt!.emit({ type: 'change' }))
    await waitFor(() => expect(calls('/communication/conversations').length).toBeGreaterThan(before))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(await screen.findByRole('button', { name: /Peer/ }))
    await screen.findByLabelText('Message')
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'hi' } })
    expect(state.rt!.typing).toHaveBeenCalledWith('chat', true)
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'hi!' } })
    act(() => { vi.advanceTimersByTime(1300) })
    expect(state.rt!.typing).toHaveBeenCalledWith('chat', false)
  } finally { vi.useRealTimers() }
})

it('uploads files and a native voice note, and rejects oversized or excessive attachments', async () => {
  await open({ chat: 'chat', draft: 'With files' })
  await screen.findAllByText('Peer')
  state.pick.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///big.bin', name: 'big.bin', size: 30 * 1024 * 1024 }] })
  fireEvent.click(screen.getByRole('button', { name: 'Attach files' }))
  expect(await screen.findByText('Could not update messages.')).toBeTruthy()
  state.pick.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///a.txt', name: 'a.txt', size: 3, mimeType: 'text/plain' }, { uri: 'file:///b', name: 'b', size: 3 }] })
  fireEvent.click(screen.getByRole('button', { name: 'Attach files' }))
  await screen.findByRole('button', { name: 'Remove a.txt' })
  fireEvent.click(screen.getByRole('button', { name: 'Use voice' }))
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(calls('/communication/conversations/chat/files/messages', 'POST')).toHaveLength(1))
  const body = calls('/communication/conversations/chat/files/messages', 'POST')[0]![2] as { files: string[]; body: string; voiceFileId: string; durationMs: number }
  expect(body.files).toHaveLength(3); expect(body.voiceFileId).toBe(body.files[2]); expect(body.durationMs).toBe(1500); expect(body.body).toBe('With files')
  expect(fetchMock.mock.calls.filter(c => String(c[0]).endsWith('/communication/conversations/chat/files'))).toHaveLength(3)
  expect(screen.queryByRole('button', { name: 'Remove a.txt' })).toBeNull()
  state.pick.mockResolvedValueOnce({ canceled: false, assets: Array.from({ length: 11 }, (_, i) => ({ uri: `file:///${i}`, name: `${i}`, size: 1 })) })
  fireEvent.click(screen.getByRole('button', { name: 'Attach files' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove 0' })).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Start rec' }))
  expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Stop rec' }))
  fireEvent.click(screen.getByRole('button', { name: 'Voice error' }))
  expect(await screen.findByText('Could not update messages.')).toBeTruthy()
})

it('sends a web voice note, refuses attachments with a reply, and fails safely without a session', async () => {
  ;(Platform as { OS: string }).OS = 'web'
  const created = vi.fn(() => 'blob:preview'); const revoked = vi.fn()
  Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoked })
  await open({ chat: 'chat' })
  await screen.findAllByText('Peer')
  fireEvent.click(screen.getByRole('button', { name: 'Use voice' }))
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(calls('/communication/conversations/chat/files/messages', 'POST')).toHaveLength(1))
  expect(fetchMock).toHaveBeenCalledWith('blob:voice')
  fireEvent.click(screen.getAllByRole('button', { name: 'Actions' })[0]!); fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
  fireEvent.click(screen.getByRole('button', { name: 'Use voice' }))
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(await screen.findByText('Could not update messages.')).toBeTruthy()
  expect(calls('/communication/conversations/chat/files/messages', 'POST')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  state.token.mockResolvedValue(null)
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(state.token).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: 'Open doc.pdf' }))
  await waitFor(() => expect(state.token.mock.calls.length).toBeGreaterThan(1))
  expect(screen.queryByRole('button', { name: 'Close preview' })).toBeNull()
  state.token.mockResolvedValue('token')
  fireEvent.click(screen.getByRole('button', { name: 'Open doc.pdf' }))
  expect(await screen.findByText('PDF preview')).toBeTruthy()
  expect(created).toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Close preview' }))
  await waitFor(() => expect(revoked).toHaveBeenCalledWith('blob:preview'))
})

it('previews voice, PDF and unsupported files natively and shares them', async () => {
  state.request.mockImplementation(async (p: string, m?: string) => p === '/communication/direct/chat/messages' ? [{ ...history[1], attachments: [{ fileId: 'z', name: 'data.zip', mimeType: 'application/zip', kind: 'FILE' }, { fileId: 'd', name: 'doc.pdf', mimeType: 'application/pdf', kind: 'FILE' }] }, history[0]] : routes(p, m))
  await open({ chat: 'chat' })
  fireEvent.click(await screen.findByRole('button', { name: 'Play voice.m4a' }))
  expect(await screen.findByText('Playback file://preview')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Open or share file' }))
  await waitFor(() => expect(state.share).toHaveBeenCalledWith('file://preview', { mimeType: 'audio/mp4' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open data.zip' }))
  expect(await screen.findByText('Preview is not available for this file.')).toBeTruthy()
  state.share.mockRejectedValueOnce(new Error('cancelled'))
  fireEvent.click(screen.getByRole('button', { name: 'Open or share file' }))
  expect(await screen.findByText('Could not update messages.')).toBeTruthy()
  fetchMock.mockResolvedValueOnce({ ok: false } as Response)
  fireEvent.click(screen.getByRole('button', { name: 'Open doc.pdf' }))
  await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(2))
  fireEvent.click(screen.getByRole('button', { name: 'Open doc.pdf' }))
  expect(await screen.findByText('PDF preview')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
})
