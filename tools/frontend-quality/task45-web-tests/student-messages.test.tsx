import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn(), real: true, previews: true, enter: true, localChats: [] as any[] }))
const modes = vi.hoisted(() => ({ apiMode: vi.fn() }))
vi.mock('../../../shared/auth/web-session', () => ({ apiMode: modes.apiMode, webClient: () => ({ authorizedRequest: state.request }) }))
// The route renders the shared MessagingWeb client in API mode (covered by shared-messaging.test.tsx).
vi.mock('@/components/LiveMessagesPage', () => ({ LiveMessagesPage: ({ initialConversation }: { initialConversation: string }) => <div>Live messaging {initialConversation}</div> }))
vi.mock('@/lib/studentSettings', () => ({ useStudentSettings: () => ({ settings: { enterToSend: state.enter, messagePreviews: state.previews } }) }))
vi.mock('@/lib/studentProfile', () => ({ useStudentProfile: () => ({ profile: { name: 'Student' } }) }))
vi.mock('@/lib/messages', () => ({ people: [{ id: 'p', name: 'Directory Student', detail: 'Student', initials: 'DS', kind: 'Student' }], useMessages: () => { const [chats, setChats] = React.useState(state.localChats); return { chats, setChats } } }))
vi.mock('@/components/WorkspaceSidebar', () => ({ WorkspaceSidebar: ({ onSelect, open, onClose }: any) => open ? <aside>{['Dashboard', 'My Project', '3D Lab', 'Component Catalog', 'Team', 'Reports'].map(name => <button key={name} onClick={() => onSelect(name)}>{name}</button>)}<button onClick={onClose}>Close sidebar</button></aside> : null }))
vi.mock('@/components/ConversationDetails', () => ({ ConversationDetails: ({ open, onClose, onUpdate, onEditGroup, onStarred, onProgress, onMeeting }: any) => open ? <aside><button onClick={() => onUpdate({ starred: true })}>Star conversation</button><button onClick={onEditGroup}>Edit details</button><button onClick={onStarred}>Open starred</button><button onClick={onProgress}>Project progress</button><button onClick={() => onMeeting('Meeting request')}>Request meeting</button><button onClick={onClose}>Close details</button></aside> : null }))
vi.mock('@/components/MessageTools', () => ({ MessageTools: ({ mode, onClose, onNavigate }: any) => mode ? <aside><button onClick={() => onNavigate('saved')}>Open saved</button><button onClick={onClose}>Close tools</button></aside> : null }))
vi.mock('@/components/ui/button', () => ({ Button: ({ children, onClick, ...props }: any) => <button onClick={onClick} {...props}>{children}</button> }))
vi.mock('@/components/ui/dialog', () => ({ Dialog: ({ children }: any) => <div>{children}</div>, DialogContent: ({ children }: any) => <div>{children}</div>, DialogHeader: ({ children }: any) => <div>{children}</div>, DialogTitle: ({ children }: any) => <div>{children}</div>, DialogDescription: ({ children }: any) => <div>{children}</div> }))
import { Route } from '../../../frontend/student/src/routes/messages'
const Page = (Route as any).options.component
beforeEach(() => { modes.apiMode.mockReset(); modes.apiMode.mockImplementation(() => state.real); modes.apiMode.mockReturnValueOnce(false); state.real = true; state.enter = true; state.previews = false; state.localChats = []; state.request.mockReset(); state.request.mockImplementation(async (path: string) => path === '/messages' ? [{ id: 'chat', peerName: 'Manager', peerRole: 'WORKSHOP_MANAGER', unread: 1, lastMessage: 'Please return kit' }] : path === '/messages/chat' ? [{ id: 'm', body: 'Please return kit', mine: false, createdAt: '2026-01-01' }] : path === '/messages/request-id' ? { id: 'request' } : {}); window.matchMedia = vi.fn().mockReturnValue({ matches: false }); Element.prototype.scrollIntoView = vi.fn() })
afterEach(cleanup)
it('renders the shared live messaging client in API mode', () => {
  modes.apiMode.mockReset(); modes.apiMode.mockReturnValue(true)
  render(<Page />)
  expect(screen.getByText(/Live messaging/)).toBeTruthy()
})
it('student reads the real conversation and sends a reply', async () => { render(<Page />); const chat = await screen.findByText('Manager'); fireEvent.click(chat); await screen.findByText('Please return kit'); const input = screen.getByPlaceholderText(/message/i); fireEvent.change(input, { target: { value: 'I will return it' } }); fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' }); await waitFor(() => expect(state.request).toHaveBeenCalledWith('/messages/chat', 'POST', { requestId: 'request', body: 'I will return it' })) })
it('filters unread conversations, searches their history and marks the opened thread read', async () => {
  const read = vi.fn(); window.addEventListener('labassist:messages-read', read)
  render(<Page />)
  await screen.findByText('Manager')
  fireEvent.click(screen.getByRole('button', { name: /Unread/ }))
  fireEvent.click(screen.getByText('Manager'))
  await waitFor(() => expect(read).toHaveBeenCalled())
  fireEvent.click(screen.getByLabelText('Search in conversation'))
  fireEvent.change(screen.getByLabelText('Search messages in this conversation'), { target: { value: 'missing' } })
  expect(screen.getByText('No matching messages. Try another word.')).toBeTruthy()
  fireEvent.keyDown(screen.getByLabelText('Search messages in this conversation'), { key: 'Escape' })
  expect(screen.queryByLabelText('Search messages in this conversation')).toBeNull()
  window.removeEventListener('labassist:messages-read', read)
})
it('preserves a failed message and reuses its request id on retry', async () => {
  let sends = 0
  state.request.mockImplementation(async (path: string, method?: string) => {
    if (method === 'POST') { if (++sends === 1) throw new Error('offline'); return {} }
    if (path === '/messages') return [{ id: 'chat', peerName: 'Manager', peerRole: 'WORKSHOP_MANAGER', unread: 0, lastMessage: 'Hello' }]
    if (path === '/messages/chat') return [{ id: 'm', body: 'Hello', mine: false, createdAt: '2026-01-01' }]
    return { id: 'request' }
  })
  render(<Page />); fireEvent.click(await screen.findByText('Manager'))
  const input = screen.getByLabelText('Message text') as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: 'I will return it' } }); fireEvent.keyDown(input, { key: 'Enter' })
  await screen.findByText('Could not send. Your message is preserved; please try again.')
  expect(input.value).toBe('I will return it')
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(state.request.mock.calls.filter(c => c[1] === 'POST')).toHaveLength(2))
  expect(state.request.mock.calls.filter(c => c[0] === '/messages/request-id')).toHaveLength(1)
})
it('shows the API failure and no invented conversation', async () => {
  state.request.mockRejectedValue(new Error('offline'))
  render(<Page />)
  expect(await screen.findByText('Could not load messages. Please retry.')).toBeTruthy()
  expect(screen.getByText('No conversations match this filter.')).toBeTruthy()
})
it('searches conversations, starts and cancels a reply, and rejects unsupported attachments', async () => {
  render(<Page />); await screen.findByText('Manager')
  fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'absent' } })
  expect(screen.getByText('No conversations match this filter.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'manager' } }); fireEvent.click(screen.getByText('Manager'))
  await screen.findByLabelText('Reply to m'); fireEvent.click(screen.getByLabelText('Reply to m'))
  expect(screen.getByText(/Replying to Manager/)).toBeTruthy(); fireEvent.click(screen.getByLabelText('Cancel reply'))
  fireEvent.change(screen.getByLabelText('Choose message attachment'), { target: { files: [new File(['x'], 'file.exe', { type: 'application/octet-stream' })] } })
  expect(screen.getByText('Choose a JPG, PNG, WebP, PDF or text file.')).toBeTruthy()
})
it('offers an empty real directory instead of mocked contacts', async () => {
  render(<Page />); await screen.findByText('Manager'); fireEvent.click(screen.getByRole('button', { name: /New Message/ }))
  fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 'someone' } })
  fireEvent.click(screen.getByRole('button', { name: 'Supervisors' }))
  expect(screen.getByText('No matching people. Try another name or student number.')).toBeTruthy()
})
it('retains local draft behavior in the existing preview mode', async () => {
  state.real = false
  state.localChats = [{ id: 'saved', name: 'Saved', detail: '', initials: '', kind: 'saved', unread: 0, messages: [] }]
  render(<Page />)
  const input = screen.getByLabelText('Message text')
  fireEvent.change(input, { target: { value: 'A private note' } }); fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('A private note')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /New Message/ })); fireEvent.click(screen.getByText('Directory Student'))
  fireEvent.change(input, { target: { value: 'Hello' } }); fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('Hello')).toBeTruthy()
})
it('updates a preview project group and validates group photos', async () => {
  state.real = false
  state.localChats = [{ id: 'saved', name: 'Saved', detail: '', initials: '', kind: 'saved', unread: 0, messages: [] }, { id: 'team', name: 'Team A', detail: 'Project', initials: 'TA', kind: 'team', unread: 1, messages: [] }]
  render(<Page />); fireEvent.click(screen.getByText('Team A')); fireEvent.click(screen.getByLabelText('Edit project group'))
  fireEvent.change(screen.getByLabelText('Choose group photo'), { target: { files: [new File(['x'], 'bad.txt', { type: 'text/plain' })] } })
  expect(screen.getByText('Choose a JPG, PNG or WebP image under 5 MB.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'New team name' } }); fireEvent.click(screen.getByRole('button', { name: 'Save Group' }))
  expect(screen.getAllByText('New team name').length).toBeGreaterThan(0)
})
it('supports preview conversation tools, starring and message replies', async () => {
  state.real = false
  state.localChats = [{ id: 'saved', name: 'Saved', detail: '', initials: '', kind: 'saved', unread: 0, messages: [{ id: 'm', text: 'A note', sender: 'you', time: 'now' }] }]
  render(<Page />)
  fireEvent.click(screen.getByLabelText('Star m')); expect(screen.getByLabelText('Unstar m')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Reply to m')); expect(screen.getByText(/Replying to yourself/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Message text'), { target: { value: 'Reply' } }); fireEvent.click(screen.getByLabelText('Save message'))
  expect(await screen.findByText('Reply')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Forward m')); fireEvent.click(screen.getByRole('button', { name: 'Close tools' }))
  fireEvent.click(screen.getByLabelText('Conversation details')); fireEvent.click(screen.getByRole('button', { name: 'Star conversation' }))
  fireEvent.click(screen.getByRole('button', { name: 'Request meeting' })); expect(await screen.findByText('Meeting request')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Open starred' })); fireEvent.click(screen.getByRole('button', { name: 'Open saved' })); fireEvent.click(screen.getByRole('button', { name: 'Close tools' }))
})
it('validates attachment size and refuses attachments in real conversations', async () => {
  render(<Page />); fireEvent.click(await screen.findByText('Manager')); await screen.findByLabelText('Reply to m')
  const tooLarge = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.txt', { type: 'text/plain' })
  fireEvent.change(screen.getByLabelText('Choose message attachment'), { target: { files: [tooLarge] } }); expect(screen.getByText('Choose a file under 5 MB.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Choose message attachment'), { target: { files: [new File(['note'], 'note.txt', { type: 'text/plain' })] } })
  await screen.findByText('note.txt'); fireEvent.change(screen.getByLabelText('Message text'), { target: { value: 'hello' } }); fireEvent.click(screen.getByLabelText('Send message'))
  expect(screen.getByText('Select a conversation and send a text message.')).toBeTruthy(); fireEvent.click(screen.getByLabelText('Remove attachment'))
})
it('navigates using the existing sidebar and validates route search', async () => {
  expect((Route as any).options.validateSearch({ chat: 'chat' })).toEqual({ chat: 'chat' })
  expect((Route as any).options.validateSearch({ chat: 42 })).toEqual({})
  expect((Route as any).options.head().meta[0].title).toContain('Messages')
  render(<Page />); fireEvent.click(screen.getByLabelText('Open menu'))
  for (const label of ['Dashboard', 'My Project', '3D Lab', 'Component Catalog', 'Team', 'Reports']) fireEvent.click(screen.getByRole('button', { name: label }))
  fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' })); expect(screen.queryByRole('button', { name: 'Team' })).toBeNull()
})
it('supports updating a project group photo in preview mode', async () => {
  state.real = false
  state.localChats = [{ id: 'saved', name: 'Saved', detail: '', initials: '', kind: 'saved', unread: 0, messages: [] }, { id: 'team', name: 'Team A', detail: 'Project', initials: 'TA', kind: 'team', unread: 0, messages: [] }]
  const originalImage = globalThis.Image
  class TestImage { onload: (() => void) | null = null; onerror: (() => void) | null = null; set src(_: string) { this.onload?.() } }
  globalThis.Image = TestImage as unknown as typeof Image
  try {
    render(<Page />); fireEvent.click(screen.getByText('Team A')); fireEvent.click(screen.getByLabelText('Edit project group'))
    fireEvent.change(screen.getByLabelText('Choose group photo'), { target: { files: [new File(['image'], 'image.png', { type: 'image/png' })] } })
    await screen.findByAltText('New group photo'); fireEvent.click(screen.getByRole('button', { name: 'Remove photo' })); expect(screen.queryByAltText('New group photo')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save Group' }))
  } finally { globalThis.Image = originalImage }
})
it('shows distinct real roles, outgoing history and empty message previews', async () => {
  state.request.mockImplementation(async (path: string) => path === '/messages' ? [
    { id: 'chat', peerName: 'Manager', peerRole: 'WORKSHOP_MANAGER', unread: 0, lastMessage: null },
    { id: 'supervisor', peerName: 'Supervisor', peerRole: 'SUPERVISOR', unread: 2, lastMessage: 'Feedback' },
    { id: 'student', peerName: 'Student Two', peerRole: 'STUDENT', unread: 0, lastMessage: null },
  ] : path === '/messages/supervisor' ? [{ id: 'sent', body: 'My question', mine: true, createdAt: '2026-01-01' }] : [])
  render(<Page />); fireEvent.click(await screen.findByText('Supervisor')); expect(await screen.findByText('My question')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Unread/ })); expect(screen.getByText('No conversations match this filter.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Starred/ })); expect(screen.getByText('No conversations match this filter.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^All$/ })); fireEvent.click(screen.getByText('Student Two')); expect(await screen.findByText('Say hello to Student.')).toBeTruthy()
})
it('navigates from conversation details and closes the mobile conversation', async () => {
  render(<Page />); fireEvent.click(await screen.findByText('Manager')); await screen.findByLabelText('Reply to m')
  fireEvent.click(screen.getByLabelText('Conversation details')); fireEvent.click(screen.getByRole('button', { name: 'Project progress' }))
  fireEvent.click(screen.getByLabelText('Conversation details')); fireEvent.click(screen.getByRole('button', { name: 'Close details' }))
  fireEvent.click(screen.getByLabelText('Back to conversations'))
  expect(screen.getByLabelText('Back to conversations')).toBeTruthy()
})
it('shows preview-mode group history with files, replies, mute and privacy settings', async () => {
  state.real = false; state.previews = false; state.enter = false
  state.localChats = [{ id: 'saved', name: 'Saved', detail: '', initials: '', kind: 'saved', unread: 0, messages: [] }, { id: 'team', name: 'Team A', detail: 'Project', photo: 'photo.png', starred: true, muted: true, kind: 'team', unread: 1, messages: [
    { id: 'a', text: 'Original', sender: 'Student', time: 'now', forwarded: true, starred: true },
    { id: 'b', text: '', sender: 'you', time: 'now', reply: { id: 'a', sender: 'Student', text: 'Original' }, attachment: { name: 'picture.png', url: 'data:image/png;base64,AA==', image: true } },
    { id: 'c', text: '', sender: 'Student', time: 'now', attachment: { name: 'notes.pdf', url: 'data:application/pdf;base64,AA==', image: false } },
  ] }]
  render(<Page />); expect(screen.getAllByText('Message preview hidden').length).toBeGreaterThan(0)
  fireEvent.click(screen.getByText('Team A')); expect(screen.getByText('Forwarded')).toBeTruthy(); expect(screen.getByAltText('picture.png')).toBeTruthy(); expect(screen.getByText('notes.pdf')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Reply to c')); expect(screen.getByText('Replying to Student')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Message text'), { target: { value: 'Got it' } }); fireEvent.keyDown(screen.getByLabelText('Message text'), { key: 'Enter' }); expect((screen.getByLabelText('Message text') as HTMLTextAreaElement).value).toBe('Got it')
  fireEvent.click(screen.getByLabelText('Send message')); expect(await screen.findByText('Got it')).toBeTruthy()
})
it('shows enabled conversation previews including attachment and empty conversation fallbacks', async () => {
  state.real = false; state.previews = true
  state.localChats = [
    { id: 'saved', name: 'Saved', detail: '', initials: '', kind: 'saved', unread: 0, messages: [] },
    { id: 'empty', name: 'Empty person', detail: 'Student', initials: 'EP', kind: 'Student', unread: 0, messages: [] },
    { id: 'file', name: 'File person', detail: 'Student', initials: 'FP', kind: 'Student', unread: 0, messages: [{ id: 'filemsg', text: '', sender: 'File person', time: '', attachment: { name: 'notes.pdf', url: 'data:application/pdf;base64,AA==', image: false } }] },
  ]
  render(<Page />)
  expect(screen.getByText('Notes, links & things to keep')).toBeTruthy()
  expect(screen.getByText('Say hello and start a conversation')).toBeTruthy()
  expect(screen.getByText('notes.pdf')).toBeTruthy()
  fireEvent.click(screen.getByText('File person')); expect(screen.getAllByText('notes.pdf').length).toBeGreaterThan(0)
})
