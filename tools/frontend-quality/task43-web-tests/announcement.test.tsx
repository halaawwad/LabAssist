import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn(), language: 'en' }))
vi.mock('lucide-react', () => ({ Megaphone: () => null }))
vi.mock('../../../shared/auth/web-session', () => ({ webClient: () => ({ authorizedRequest: state.request }) }))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext', () => ({ useI18n: () => ({ language: state.language, dir: state.language === 'ar' ? 'rtl' : 'ltr' }) }))
import { AnnouncementAction } from '../../../frontend/workshop/src/components/AnnouncementAction'

const rows = [
  { id: 'group1', name: 'Team 1', projectNumber: 'P1', termId: 'term1', termName: 'Term 1' },
  { id: 'group2', name: 'Team 2', projectNumber: null, termId: 'term2', termName: 'Term 2' },
]
describe('manager announcement form', () => {
  beforeEach(() => { state.language = 'en'; state.request.mockReset(); state.request.mockImplementation(async (path: string) => path.endsWith('/groups') ? rows : path.endsWith('/request-id') ? { id: 'request' } : {}) })
  afterEach(cleanup)
  it('selects a current group and priority, then confirms before sending', async () => {
    render(<AnnouncementAction />)
    fireEvent.click(screen.getByRole('button', { name: 'Send announcement' }))
    await screen.findByRole('option', { name: 'Term 1' })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Safety' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Wear goggles' } })
    fireEvent.change(screen.getByLabelText('Recipients'), { target: { value: 'GROUP' } })
    fireEvent.change(screen.getByLabelText('Group'), { target: { value: 'group1' } })
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'URGENT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(state.request).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm send' }))
    await waitFor(() => expect(state.request).toHaveBeenCalledWith('/workshop-announcements', 'POST', { requestId: 'request', termId: 'term1', audience: 'GROUP', groupId: 'group1', title: 'Safety', message: 'Wear goggles', priority: 'URGENT' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('handles loading failures, retry, empty audiences and term changes', async () => {
    let attempts = 0
    state.request.mockImplementation(async (path: string) => path.endsWith('/request-id') ? { id: 'request' } : path.endsWith('/groups') ? (++attempts === 1 ? Promise.reject(new Error('offline')) : attempts === 2 ? [] : rows) : {})
    render(<AnnouncementAction />)
    fireEvent.click(screen.getByRole('button', { name: 'Send announcement' }))
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('No eligible groups for the current term.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send announcement' }))
    await screen.findByRole('option', { name: 'Term 2' })
    fireEvent.change(screen.getByLabelText('Academic term'), { target: { value: 'term2' } })
    fireEvent.change(screen.getByLabelText('Recipients'), { target: { value: 'GROUP' } })
    expect(screen.getByRole('option', { name: 'Team 2' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'P1' })).toBeNull()
  })
  it('uses the existing RTL presentation and prevents empty sends', async () => {
    state.language = 'ar'; render(<AnnouncementAction />)
    fireEvent.click(screen.getByRole('button', { name: 'إرسال إعلان' }))
    await screen.findByRole('option', { name: 'Term 1' })
    expect(screen.getByRole('dialog').getAttribute('dir')).toBe('rtl')
    expect((screen.getByRole('button', { name: 'إرسال' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('retries a failed send with the same request identifier', async () => {
    let posts = 0
    state.request.mockImplementation(async (path: string) => path.endsWith('/groups') ? rows : path.endsWith('/request-id') ? { id: 'stable-request' } : (++posts === 1 ? Promise.reject(new Error('offline')) : {}))
    render(<AnnouncementAction />)
    fireEvent.click(screen.getByRole('button', { name: 'Send announcement' }))
    await screen.findByRole('option', { name: 'Term 1' })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Notice' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Message' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm send' }))
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm send' }))
    await waitFor(() => expect(posts).toBe(2))
    const sent = state.request.mock.calls.filter(call => call[0] === '/workshop-announcements')
    expect(sent.map(call => call[2].requestId)).toEqual(['stable-request', 'stable-request'])
  })
})
