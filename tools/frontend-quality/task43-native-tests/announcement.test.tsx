import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn(), language: 'en' }))
vi.mock('@/components', () => ({
  AppText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => <button disabled={disabled} onClick={onPress}>{title}</button>,
}))
vi.mock('@/components/MobileKit', () => ({
  useCopy: () => (en: string, ar: string) => state.language === 'ar' ? ar : en,
  Field: ({ label, value, onChangeText }: { label: string; value: string; onChangeText: (v: string) => void }) => <label>{label}<input value={value} onChange={e => onChangeText(e.target.value)} /></label>,
  SelectField: ({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { id: string; label: string }[] }) => <label>{label}<select value={value} onChange={e => onChange(e.target.value)}><option value="">Select</option>{options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>,
  FormSheet: ({ visible, children, footer, onClose }: { visible: boolean; children: React.ReactNode; footer: React.ReactNode; onClose: () => void }) => visible ? <div role="dialog">{children}{footer}<button onClick={onClose}>Close</button></div> : null,
}))
vi.mock('@/features/auth/client', () => ({ authClient: { authorizedRequest: state.request } }))
import { AnnouncementAction } from '../../../mobile/src/features/workshop/AnnouncementAction'

describe('mobile manager announcements', () => {
  beforeEach(() => { state.language = 'en'; state.request.mockReset(); state.request.mockImplementation(async (path: string) => path.endsWith('/groups') ? [{ id: 'group', name: 'Team', projectNumber: 'P1', termId: 'term', termName: 'Term' }] : path.endsWith('/request-id') ? { id: 'request' } : {}) })
  afterEach(cleanup)
  it('sends a confirmed group announcement through the API', async () => {
    render(<AnnouncementAction />)
    fireEvent.click(screen.getByRole('button', { name: 'Send announcement' }))
    await screen.findByRole('option', { name: 'Term' })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Safety' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Goggles' } })
    fireEvent.change(screen.getByLabelText('Recipients'), { target: { value: 'GROUP' } })
    fireEvent.change(screen.getByLabelText('Group'), { target: { value: 'group' } })
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'IMPORTANT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(state.request).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm send' }))
    await waitFor(() => expect(state.request).toHaveBeenCalledWith('/workshop-announcements', 'POST', { requestId: 'request', termId: 'term', audience: 'GROUP', groupId: 'group', title: 'Safety', message: 'Goggles', priority: 'IMPORTANT' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('offers retry for loading or sending errors and displays empty groups', async () => {
    let attempts = 0
    state.request.mockImplementation(async (path: string) => path.endsWith('/request-id') ? { id: 'request' } : path.endsWith('/groups') ? (++attempts === 1 ? Promise.reject(new Error('offline')) : []) : {})
    render(<AnnouncementAction />)
    fireEvent.click(screen.getByRole('button', { name: 'Send announcement' }))
    await screen.findByText('Could not complete the request.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('No eligible groups for the current term.')
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  })
  it('renders the action in Arabic', async () => {
    state.language = 'ar'; render(<AnnouncementAction />)
    fireEvent.click(screen.getByRole('button', { name: 'إرسال إعلان' }))
    await screen.findByRole('option', { name: 'Term' })
    expect(screen.getByLabelText('العنوان')).toBeTruthy()
  })
})
