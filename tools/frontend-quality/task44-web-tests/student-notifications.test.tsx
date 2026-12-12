// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn(), api: true, chats: [] as any[], meetings: [] as any[], requests: [] as any[], settings: { reportReminders: false, meetingReminders: false, messagePreviews: true }, weekly: {} as Record<string, any> }))
vi.mock('../../../shared/auth/web-session', () => ({ apiMode: () => state.api, webClient: () => ({ authorizedRequest: state.request }) }))
vi.mock('@/lib/messages', () => ({ useMessages: () => ({ chats: state.chats, meetings: state.meetings }) }))
vi.mock('@/lib/reports', () => ({ useReports: () => ({ weekly: state.weekly }), thisWeek: () => 'week' }))
vi.mock('@/lib/partRequests', () => ({ usePartRequests: () => ({ requests: state.requests }) }))
vi.mock('@/lib/studentSettings', () => ({ useStudentSettings: () => ({ settings: state.settings }) }))
vi.mock('@/lib/workshopInventory', () => ({ workshopStock: [] }))
import { NotificationsProvider, useNotifications } from '../../../frontend/student/src/lib/notifications'

it('exposes old table notifications as map navigation targets and persists a read action', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  state.request.mockImplementation(async (path: string) => path === '/notifications' ? [
    { id: 'old', body: 'Moved', category: 'table', createdAt: '2026-01-01', readAt: null },
    { id: 'irrelevant', body: 'Other', category: 'other', createdAt: '2026-01-02', readAt: null },
  ] : [])
  let target = ''
  function Probe() {
    const notices = useNotifications()
    target = notices.items[0]?.target ?? ''
    return <button onClick={() => notices.markRead('table-old')}>{notices.items[0]?.description}</button>
  }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(target).toBe('workshopMap')
  expect(host.textContent).toBe('Moved')
  await act(async () => host.querySelector('button')!.click())
  expect(state.request).toHaveBeenCalledWith('/notifications/old/read', 'POST')
  await act(async () => root.unmount()); host.remove()
})

it('groups absence corrections and other reminders while supporting dismissal and mark-all', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  state.chats = [{ id: 'chat', unread: 2, muted: false, kind: 'team', name: 'Team', messages: [{ id: 't1', text: 'Hello' }] }, { id: 'muted', unread: 1, muted: true, kind: 'team', messages: [] }, { id: 'saved', unread: 1, muted: false, kind: 'saved', messages: [] }]
  state.meetings = [{ id: 'm', startsAt: '2099-01-02T12:00:00Z', title: 'Meeting' }, { id: 'old', startsAt: '2000-01-02T12:00:00Z', title: 'Old' }]
  state.settings = { reportReminders: true, meetingReminders: true, messagePreviews: false }
  state.weekly = { week: { status: 'Reviewed', feedback: { text: 'Good' } } }
  state.requests = [{ id: 'r', partId: 'part', quantity: 2, status: 'Ready for Pickup', updatedAt: 'now' }, { id: 'r2', partId: 'part', quantity: 1, note: 'note', status: 'Rejected', updatedAt: 'now' }, { id: 'r3', partId: 'part', quantity: 1, status: 'Approved', updatedAt: 'now' }, { id: 'r4', partId: 'part', quantity: 1, status: 'Pending', updatedAt: 'now' }, { id: 'draft', status: 'Draft' }]
  state.request.mockImplementation(async (path: string) => path === '/workshop-attendance/notifications' ? [
    { id: 'a', body: 'Attendance corrected to present on 2026-01-01', createdAt: '2026-01-01' },
    { id: 'b', body: 'Absent on 2026-01-02', createdAt: '2026-01-02' },
  ] : path === '/notifications' ? [{ id: 'read', body: null, category: 'table', createdAt: '2026-01-03', readAt: '2026-01-04' }] : path === '/messages' ? [{ id: 'chat', peerName: 'Team', unread: 2, lastMessage: 'Hello' }] : [])
  let snapshot: ReturnType<typeof useNotifications>
  function Probe() { snapshot = useNotifications(); return <button onClick={() => snapshot.markAll()}>{snapshot.items.map(item => item.title).join('|')}</button> }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(host.textContent).toContain('Attendance corrected to present')
  expect(host.textContent).toContain('Workshop absence')
  expect(snapshot!.items.find(item => item.target === 'messages')?.description).toBe('Message preview hidden')
  expect(snapshot!.read).toContain('table-read')
  await act(async () => host.querySelector('button')!.click())
  expect(snapshot!.read.length).toBe(snapshot!.items.length)
  await act(async () => snapshot!.dismiss('attendance-a'))
  expect(snapshot!.items.some(item => item.id === 'attendance-a')).toBe(false)
  await act(async () => root.unmount()); host.remove()
  state.chats = []; state.meetings = []; state.requests = []; state.weekly = {}; state.settings = { reportReminders: false, meetingReminders: false, messagePreviews: true }
})

it('handles inbox failures without presenting local messages as real', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  state.chats = [{ id: 'chat', unread: 1, muted: false, kind: 'team', name: 'Team', messages: [{ id: 'm1', attachment: { name: 'diagram.png' } }] }]
  state.settings = { reportReminders: true, meetingReminders: true, messagePreviews: true }
  state.weekly = { week: { status: 'Submitted' } }
  state.request.mockRejectedValue(new Error('offline'))
  let snapshot: ReturnType<typeof useNotifications>
  function Probe() { snapshot = useNotifications(); return <span>{snapshot.items.map(item => item.description).join('|')}</span> }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(host.textContent).not.toContain('diagram.png')
  expect(host.textContent).toContain('Your report is recorded')
  await act(async () => { snapshot!.markRead('message-chat-m1'); snapshot!.markRead('message-chat-m1'); snapshot!.setOpen(true) })
  expect(snapshot!.read).toEqual(['message-chat-m1'])
  expect(snapshot!.open).toBe(true)
  await act(async () => root.unmount()); host.remove()
  state.chats = []; state.weekly = {}; state.settings = { reportReminders: false, meetingReminders: false, messagePreviews: true }
})

it('does not call the inbox API when real API mode is disabled', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = false; state.request.mockClear()
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><span>Ready</span></NotificationsProvider>))
  expect(state.request).not.toHaveBeenCalled()
  await act(async () => root.unmount()); host.remove(); state.api = true
})

it('shows real announcements newest first and synchronizes individual and bulk read state', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = true; state.request.mockReset()
  let marked = false
  state.request.mockImplementation(async (path: string) => path === '/notifications' ? [
    { id: 'one', body: 'First', title: 'Safety', priority: 'URGENT', category: 'announcement', createdAt: '2026-01-03', readAt: marked ? '2026-01-04' : null },
    { id: 'two', body: null, title: null, priority: null, category: 'announcement', createdAt: '2026-01-02', readAt: null },
    { id: 'three', body: 'Table', category: 'table', createdAt: '2026-01-01', readAt: null },
  ] : path.endsWith('/read') ? (marked = true, {}) : [])
  let snapshot: ReturnType<typeof useNotifications>
  function Probe() { snapshot = useNotifications(); return <span /> }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(snapshot!.items.slice(0, 3).map(item => item.id)).toEqual(['announcement-one', 'announcement-two', 'table-three'])
  expect(snapshot!.items[0]).toMatchObject({ title: 'Safety', announcementPriority: 'URGENT', target: 'announcement' })
  expect(snapshot!.items[1].title).toBe('Workshop announcement')
  await act(async () => snapshot!.markRead('announcement-one'))
  expect(state.request).toHaveBeenCalledWith('/notifications/one/read', 'POST')
  await act(async () => { snapshot!.setOpen(true); await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(snapshot!.read).toContain('announcement-one')
  await act(async () => snapshot!.markAll())
  expect(state.request).toHaveBeenCalledWith('/notifications/read-all', 'POST')
  await act(async () => root.unmount()); host.remove()
})

it('shows equipment notifications and persists their read status', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = true; state.request.mockReset()
  state.request.mockImplementation(async (path: string) => path === '/notifications' ? [{ id: 'kit', body: 'Returned: Multimeter', category: 'equipment', createdAt: '2026-01-04', readAt: null }] : [])
  let snapshot: ReturnType<typeof useNotifications>
  function Probe() { snapshot = useNotifications(); return <button onClick={() => snapshot.markRead('equipment-kit')}>{snapshot.items[0]?.title}</button> }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(host.textContent).toContain('Equipment update')
  await act(async () => host.querySelector('button')!.click())
  expect(state.request).toHaveBeenCalledWith('/notifications/kit/read', 'POST')
  await act(async () => root.unmount()); host.remove()
})

it('reads real message threads via the server and restores unread state for a new message', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = true; state.request.mockReset()
  let unread = 1
  state.request.mockImplementation(async (path: string) => path === '/messages' ? [{ id: 'chat', peerName: 'Manager', unread, lastMessage: null }, { id: 'quiet', peerName: 'Other', unread: 0, lastMessage: null }] : path === '/messages/chat' ? (unread = 0, []) : [])
  let snapshot: ReturnType<typeof useNotifications>
  function Probe() { snapshot = useNotifications(); return <span /> }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(snapshot!.items.find(item => item.id === 'live-message-chat')?.description).toBe('New message')
  await act(async () => { snapshot!.markRead('live-message-chat'); await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(state.request).toHaveBeenCalledWith('/messages/chat'); expect(snapshot!.read).toContain('live-message-chat')
  unread = 1; await act(async () => { window.dispatchEvent(new Event('labassist:messages-read')); await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(snapshot!.read).not.toContain('live-message-chat')
  await act(async () => root.unmount()); host.remove()
})

it('preserves unread state when a server read fails', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = true; state.request.mockReset()
  state.request.mockImplementation(async (path: string) => path === '/messages' ? [{ id: 'chat', peerName: 'Manager', unread: 1, lastMessage: 'Reminder' }] : path === '/messages/chat' ? Promise.reject(new Error('offline')) : [])
  let snapshot: ReturnType<typeof useNotifications>
  function Probe() { snapshot = useNotifications(); return <span /> }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(snapshot!.items.find(item => item.id === 'live-message-chat')?.description).toBe('Reminder')
  await act(async () => { snapshot!.markRead('live-message-chat'); await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(snapshot!.read).not.toContain('live-message-chat')
  await act(async () => root.unmount()); host.remove()
})

it('shows only eligible preview conversations and marks preview notices read locally', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = false; state.request.mockClear()
  state.chats = [
    { id: 'one', unread: 1, muted: false, kind: 'team', name: 'First', messages: [{ id: 't1', text: 'Hello' }] },
    { id: 'two', unread: 2, muted: false, kind: 'student', name: 'Second', messages: [{ id: 'f', attachment: { name: 'diagram.png' } }] },
    { id: 'three', unread: 1, muted: false, kind: 'student', name: 'Third', messages: [] },
    { id: 'muted', unread: 1, muted: true, kind: 'student', messages: [] },
    { id: 'saved', unread: 1, muted: false, kind: 'saved', messages: [] },
  ]
  let snapshot: ReturnType<typeof useNotifications>
  function Probe() { snapshot = useNotifications(); return <span /> }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  expect(snapshot!.items.map(item => item.description)).toEqual(['Hello', 'diagram.png', 'New message'])
  expect(snapshot!.items[0]).toMatchObject({ sample: true, caption: '1 unread message' })
  expect(snapshot!.items[1].caption).toBe('2 unread messages')
  await act(async () => { snapshot!.markRead('message-one-t1'); snapshot!.markAll() })
  expect(snapshot!.read).toHaveLength(3); expect(state.request).not.toHaveBeenCalled()
  await act(async () => root.unmount()); host.remove(); state.chats = []; state.api = true
})

it('routes Learning Hub notices and retains only valid workspace identifiers', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = true; state.request.mockReset()
  state.request.mockImplementation(async (path: string) => path === '/notifications' ? [
    { id: 'with-workspace', kind: 'LEARNING_HUB', category: null, body: 'Lesson ready', data: { workspaceId: 'workspace-1' }, createdAt: '2026-01-02', readAt: null },
    { id: 'without-workspace', kind: 'LEARNING_HUB', category: null, body: null, data: { workspaceId: 123 }, createdAt: '2026-01-01', readAt: '2026-01-03' },
  ] : [])
  let snapshot: ReturnType<typeof useNotifications>
  function Probe() { snapshot = useNotifications(); return <span /> }
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<NotificationsProvider><Probe /></NotificationsProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(snapshot!.items.find(item => item.id === 'learning-with-workspace')).toMatchObject({ target: 'learningHub', workspaceId: 'workspace-1', description: 'Lesson ready' })
  expect(snapshot!.items.find(item => item.id === 'learning-without-workspace')).toMatchObject({ target: 'learningHub', description: 'Learning Hub update' })
  expect(snapshot!.items.find(item => item.id === 'learning-without-workspace')).not.toHaveProperty('workspaceId')
  expect(snapshot!.read).toContain('learning-without-workspace')
  await act(async () => root.unmount()); host.remove()
})
