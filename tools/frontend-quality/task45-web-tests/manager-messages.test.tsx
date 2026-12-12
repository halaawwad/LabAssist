import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn(), open: vi.fn(), send: vi.fn(), real: true, conversations: [] as any[], params: new URLSearchParams('chat=chat&draft=Please+return+the+kit') }))
vi.mock('react-router-dom', () => ({ useSearchParams: () => [state.params] }))
vi.mock('lucide-react', () => Object.fromEntries('Bell BellOff Check CheckCheck Copy FileText Forward Images LogOut MessageSquarePlus Mic MoreHorizontal Paperclip Pencil Pin Reply Search Send Square Trash2 UserMinus UserPlus Users X ChevronDown Smile'.split(' ').map(name => [name, () => null])))
const client = { authorizedRequest: state.request, getAccessToken: async () => 'token', getCurrentAccount: async () => ({id:'self'}) }
vi.mock('../../../shared/auth/web-session', () => ({ apiMode: () => state.real, webClient: () => client }))
vi.mock('../../../shared/messaging/realtime', () => ({MessagingRealtime: class {start() {} stop() {} subscribe() {} unsubscribe() {} typing() {}}}))
vi.mock('../../../frontend/workshop/src/components/Avatar', () => ({ Avatar: () => null }))
vi.mock('../../../frontend/workshop/src/components/PageHeader', () => ({ PageHeader: () => null }))
vi.mock('../../../frontend/workshop/src/components/FilterChips', () => ({ FilterChips: ({ options, onChange }: any) => <div>{options.map((item: any) => <button key={item.id} onClick={() => onChange(item.id)}>{item.label}</button>)}</div> }))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext', () => ({ useI18n: () => ({ t: (key: string) => key, formatRelative: () => 'today' }) }))
vi.mock('../../../frontend/workshop/src/state/workshopContext', () => ({ useWorkshop: () => ({ conversations: state.conversations, sendMessage: state.send, openConversation: state.open }) }))
import { MessagesPage } from '../../../frontend/workshop/src/pages/MessagesPage'

beforeEach(() => {
  state.real = true; state.conversations = []; state.send.mockClear(); state.open.mockClear(); state.params = new URLSearchParams('chat=chat&draft=Please+return+the+kit')
  state.request.mockReset()
  Element.prototype.scrollIntoView = vi.fn()
  state.request.mockImplementation(async (path: string) => path === '/communication/conversations' ? [{ id: 'chat', kind:'DIRECT', name:'', peerName: 'Student', peerRole: 'STUDENT', unread: 1, lastMessage: 'Hello' }] : path === '/communication/direct/chat/messages' ? [{ id: 'm', body: 'Hello', senderId:'peer', reactions:[], attachments:[], readByAccountIds:[], createdAt: '2026-01-01' }] : path.endsWith('/files') || path.endsWith('/pins') ? [] : { id: 'request' })
})
afterEach(cleanup)

it('loads the selected conversation and sends an edited reminder', async () => {
  render(<MessagesPage />)
  const input = await screen.findByLabelText('messages.placeholder') as HTMLInputElement
  expect(input.value).toBe('Please return the kit')
  expect(state.request).toHaveBeenCalledWith('/communication/direct/chat/messages')
  fireEvent.change(input, { target: { value: 'Please return the multimeter' } })
  fireEvent.click(screen.getByRole('button', { name: 'messages.send' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/direct/chat/messages', 'POST', { requestId: 'request', body: 'Please return the multimeter' }))
})

it('shows a load error without displaying fabricated conversations', async () => {
  state.request.mockRejectedValue(new Error('offline'))
  render(<MessagesPage />)
  expect((await screen.findByRole('alert')).textContent).toContain('Unable to load messages')
  expect(screen.queryByText('Student')).toBeNull()
})
it('filters unread conversations and opens their history', async () => {
  state.params = new URLSearchParams()
  state.request.mockImplementation(async (path: string) => path === '/communication/conversations' ? [
    {id:'chat',kind:'DIRECT',name:'',peerName:'Student',unread:2,lastMessage:'Hello'},
    {id:'other',kind:'GROUP',name:'Project Team',peerName:null,unread:0,lastMessage:null},
  ] : [])
  render(<MessagesPage />)
  await screen.findByText('Student')
  fireEvent.click(screen.getByRole('button', { name: 'Unread' }))
  expect(screen.queryByText('Project Team')).toBeNull()
  fireEvent.click(screen.getByText('Student'))
  await waitFor(()=>expect(state.request).toHaveBeenCalledWith('/communication/direct/chat/messages'))
})
it('retains the message when sending fails', async () => {
  state.request.mockImplementation(async (path: string, method?: string) => { if (method === 'POST' && path !== '/communication/self') throw new Error('offline'); return path === '/communication/conversations' ? [{ id: 'chat',kind:'DIRECT',name:'', peerName: 'Student', peerRole: 'STUDENT', unread: 1, lastMessage: null }] : path === '/communication/direct/chat/messages' || path.endsWith('/files') || path.endsWith('/pins') ? [] : { id: 'request' } })
  render(<MessagesPage />); const input = await screen.findByLabelText('messages.placeholder') as HTMLInputElement
  fireEvent.click(screen.getByRole('button', { name: 'messages.send' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Unable to send'); expect(input.value).toBe('Please return the kit')
})
it('preserves the existing local conversation mode', async () => {
  state.real = false; state.params = new URLSearchParams()
  state.conversations = [{ id: 'local', kind: 'student', name: 'Student', detail: 'Project', unread: 1, messages: [] }]
  render(<MessagesPage />)
  await waitFor(() => expect(state.open).toHaveBeenCalledWith('local'))
  fireEvent.change(screen.getByLabelText('messages.placeholder'), { target: { value: 'Hello' } }); fireEvent.click(screen.getByRole('button', { name: 'messages.send' }))
  expect(state.send).toHaveBeenCalledWith('local', 'Hello'); expect(state.request).not.toHaveBeenCalled()
})
it('uploads selected files and sends their returned IDs to the messaging API', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ id: 'file-id' }) } as Response)
  try {
    render(<MessagesPage />)
    await screen.findByLabelText('messages.placeholder')
    const picker = document.querySelector('input[type=file]')!
    fireEvent.change(picker, { target: { files: [new File(['content'], 'note.txt', { type: 'text/plain' })] } })
    fireEvent.click(screen.getByRole('button', { name: 'messages.send' }))
    await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/conversations/chat/files/messages', 'POST', { requestId: 'request', files: ['file-id'], body: 'Please return the kit' }))
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/communication/conversations/chat/files'), expect.objectContaining({ method: 'POST', body: expect.any(FormData) }))
  } finally { fetchMock.mockRestore() }
})
it('previews and cancels a recorded voice message', async () => {
  const stopTrack = vi.fn()
  class FakeRecorder {
    state = 'inactive'; mimeType = 'audio/webm'; ondataavailable?: (event: { data: Blob }) => void; onstop?: () => void
    start() { this.state = 'recording' }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['voice']) }); this.onstop?.() }
  }
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) } })
  const create = vi.fn(() => 'blob:voice'), revoke = vi.fn()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }))
  try {
    render(<MessagesPage />); await screen.findByLabelText('messages.placeholder')
    fireEvent.click(screen.getByRole('button', { name: 'Record a voice note' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop recording' }))
    expect(await screen.findByRole('button', { name: 'Cancel voice note' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel voice note' }))
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:voice'))
    expect(stopTrack).toHaveBeenCalled()
  } finally { vi.unstubAllGlobals() }
})

it('filters, switches and reads local preview conversations, and shows the empty state', async () => {
  state.real = false; state.params = new URLSearchParams('chat=group')
  state.conversations = [
    { id: 'student', kind: 'student', name: 'Student A', detail: 'Robot Arm', unread: 2, messages: [{ id: 'm1', text: 'Need the multimeter', fromMe: false, at: '2026-12-01T08:00:00Z' }] },
    { id: 'group', kind: 'group', name: 'Robot Arm team', detail: '3 students', unread: 0, messages: [{ id: 'm2', text: 'Kit returned', fromMe: true, at: '2026-12-01T09:00:00Z' }] },
  ]
  render(<MessagesPage />)
  await waitFor(() => expect(state.open).toHaveBeenCalledWith('group'))
  expect(screen.getByText('messages.you · today')).toBeTruthy()
  expect(screen.getByText('2')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'messages.kinds.supervisor' }))
  expect(screen.queryByText('Student A')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'messages.kinds.student' }))
  fireEvent.click(screen.getByText('Student A'))
  await waitFor(() => expect(state.open).toHaveBeenCalledWith('student'))
  expect(screen.getAllByText('Need the multimeter').length).toBeGreaterThan(0)
  expect((screen.getByRole('button', { name: 'messages.send' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.submit(screen.getByLabelText('messages.placeholder').closest('form')!)
  expect(state.send).not.toHaveBeenCalled()
  cleanup()
  state.conversations = []; state.params = new URLSearchParams()
  render(<MessagesPage />)
  expect(screen.getByText('messages.select')).toBeTruthy()
  expect(state.open).not.toHaveBeenCalledWith('')
})
