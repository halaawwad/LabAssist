import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn(), open: vi.fn(), send: vi.fn(), real: true, conversations: [] as any[], params: new URLSearchParams('chat=chat&draft=Please+return+the+kit') }))
vi.mock('react-router-dom', () => ({ useSearchParams: () => [state.params] }))
vi.mock('lucide-react', () => ({ Send: () => null }))
vi.mock('../../../shared/auth/web-session', () => ({ apiMode: () => state.real, webClient: () => ({ authorizedRequest: state.request }) }))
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
  state.request.mockImplementation(async (path: string) => path === '/messages' ? [{ id: 'chat', peerName: 'Student', peerRole: 'STUDENT', unread: 1, lastMessage: 'Hello' }] : path === '/messages/chat' ? [{ id: 'm', body: 'Hello', mine: false, createdAt: '2026-01-01' }] : { id: 'request' })
})
afterEach(cleanup)

it('loads the selected conversation and sends an edited reminder', async () => {
  render(<MessagesPage />)
  const input = await screen.findByLabelText('messages.placeholder') as HTMLInputElement
  expect(input.value).toBe('Please return the kit')
  expect(state.request).toHaveBeenCalledWith('/messages/chat')
  fireEvent.change(input, { target: { value: 'Please return the multimeter' } })
  fireEvent.click(screen.getByRole('button', { name: 'messages.send' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/messages/chat', 'POST', { requestId: 'request', body: 'Please return the multimeter' }))
})

it('shows a load error without displaying fabricated conversations', async () => {
  state.request.mockRejectedValue(new Error('offline'))
  render(<MessagesPage />)
  expect((await screen.findByRole('alert')).textContent).toContain('Could not load messages')
  expect(screen.queryByText('Student')).toBeNull()
})
it('filters real conversations and opens their history', async () => {
  state.params = new URLSearchParams()
  state.request.mockImplementation(async (path: string) => path === '/messages' ? [{ id: 'chat', peerName: 'Student', peerRole: 'STUDENT', unread: 2, lastMessage: 'Hello' }, { id: 'other', peerName: 'Supervisor', peerRole: 'SUPERVISOR', unread: 0, lastMessage: null }] : [])
  render(<MessagesPage />); await screen.findByText('Student')
  fireEvent.click(screen.getByRole('button', { name: 'messages.kinds.supervisor' })); expect(screen.queryByText('Student')).toBeNull()
  fireEvent.click(screen.getByText('Supervisor')); await waitFor(() => expect(state.request).toHaveBeenCalledWith('/messages/other'))
  fireEvent.click(screen.getByRole('button', { name: 'messages.all' })); expect(screen.getByText('Student')).toBeTruthy()
  state.params = new URLSearchParams('chat=chat&draft=Please+return+the+kit')
})
it('retains the message when sending fails', async () => {
  state.request.mockImplementation(async (path: string, method?: string) => { if (method === 'POST') throw new Error('offline'); return path === '/messages' ? [{ id: 'chat', peerName: 'Student', peerRole: 'STUDENT', unread: 1, lastMessage: null }] : path === '/messages/chat' ? [] : { id: 'request' } })
  render(<MessagesPage />); const input = await screen.findByLabelText('messages.placeholder') as HTMLInputElement
  fireEvent.click(screen.getByRole('button', { name: 'messages.send' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Could not send message'); expect(input.value).toBe('Please return the kit')
})
it('preserves the existing local conversation mode', async () => {
  state.real = false; state.params = new URLSearchParams()
  state.conversations = [{ id: 'local', kind: 'student', name: 'Student', detail: 'Project', unread: 1, messages: [] }]
  render(<MessagesPage />)
  await waitFor(() => expect(state.open).toHaveBeenCalledWith('local'))
  fireEvent.change(screen.getByLabelText('messages.placeholder'), { target: { value: 'Hello' } }); fireEvent.click(screen.getByRole('button', { name: 'messages.send' }))
  expect(state.send).toHaveBeenCalledWith('local', 'Hello'); expect(state.request).not.toHaveBeenCalled()
})
