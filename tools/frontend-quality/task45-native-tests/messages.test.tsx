import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn(), changed: vi.fn() }))
vi.mock('@/features/auth/client', () => ({ authClient: { authorizedRequest: state.request } }))
vi.mock('@/features/shared/notificationInbox', () => ({ notificationsChanged: state.changed }))
vi.mock('@/components', () => ({ AppText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => <button onClick={onPress} disabled={disabled}>{title}</button> }))
vi.mock('@/components/MobileKit', () => ({ useCopy: () => (en: string) => en, Panel: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/MobileInput', () => ({ MobileInput: ({ value, onChangeText }: { value: string; onChangeText: (s: string) => void }) => <input aria-label="Message" value={value} onChange={e => onChangeText(e.target.value)} /> }))
vi.mock('@/components/MessageBubble', () => ({ MessageBubble: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/ConversationUI', () => ({ ConversationComposer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationComposerRow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ConversationText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, ConversationInboxRow: ({ name, unread, onPress }: { name: string; unread: number; onPress: () => void }) => <button onClick={onPress}>{name} {unread}</button> }))
import { LiveMessages } from '../../../mobile/src/native/LiveMessages'
beforeEach(() => { state.request.mockReset(); state.changed.mockClear(); (globalThis as any).__task45params = {}; state.request.mockImplementation(async (path: string) => path === '/messages' ? [{ id: 'chat', peerName: 'Peer', unread: 1, peerRole: 'STUDENT', lastMessage: 'Hello' }] : path === '/messages/chat' ? [{ id: 'm', body: 'Hello', mine: false, createdAt: '2026-01-01' }] : path === '/messages/request-id' ? { id: 'request' } : {}) })
afterEach(cleanup)
it('manager reviews and sends the editable reminder', async () => { (globalThis as any).__task45params = { chat: 'chat', draft: 'Please return the Wire Cutter' }; render(<LiveMessages />); await screen.findByText('Hello'); const input = screen.getByLabelText('Message') as HTMLInputElement; expect(input.value).toContain('Wire Cutter'); fireEvent.change(input, { target: { value: 'Please return it tomorrow' } }); fireEvent.click(screen.getByRole('button', { name: 'Send' })); await waitFor(() => expect(state.request).toHaveBeenCalledWith('/messages/chat', 'POST', { requestId: 'request', body: 'Please return it tomorrow' })) })
it('student opens an unread conversation and sends a reply', async () => { render(<LiveMessages />); fireEvent.click(await screen.findByRole('button', { name: 'Peer 1' })); await screen.findByText('Hello'); expect(state.changed).toHaveBeenCalled(); fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'I will return it' } }); fireEvent.click(screen.getByRole('button', { name: 'Send' })); await waitFor(() => expect(state.request).toHaveBeenCalledWith('/messages/chat', 'POST', { requestId: 'request', body: 'I will return it' })) })
it('shows the empty inbox and retries a failed load', async () => {
 let attempts = 0
 state.request.mockImplementation(async () => { if (++attempts === 1) throw new Error('offline'); return [] })
 render(<LiveMessages />); await screen.findByText('Could not update messages.'); fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
 expect(await screen.findByText('No conversations yet.')).toBeTruthy()
})
it('preserves the draft and request id after an uncertain send failure', async () => {
 let attempts = 0
 state.request.mockImplementation(async (path: string, method?: string) => {
   if (method === 'POST') { if (++attempts === 1) throw new Error('offline'); return {} }
   return path === '/messages' ? [{ id: 'chat', peerName: 'Peer', unread: 0, peerRole: 'STUDENT', lastMessage: null }] : path === '/messages/chat' ? [] : { id: 'request' }
 })
 ;(globalThis as any).__task45params = { chat: 'chat', draft: 'Please return it' }
 render(<LiveMessages />); await screen.findByRole('button', { name: 'Send' }); fireEvent.click(screen.getByRole('button', { name: 'Send' }))
 await screen.findByText('Could not update messages.')
 expect((screen.getByLabelText('Message') as HTMLInputElement).value).toBe('Please return it')
 fireEvent.click(screen.getByRole('button', { name: 'Send' }))
 await waitFor(() => expect(state.request.mock.calls.filter(c => c[1] === 'POST')).toHaveLength(2))
 expect(state.request.mock.calls.filter(c => c[0] === '/messages/request-id')).toHaveLength(1)
 fireEvent.click(screen.getByRole('button', { name: 'Back' }))
})
