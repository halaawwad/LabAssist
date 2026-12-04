import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn(), open: vi.fn(async () => {}) }))
;(globalThis as { __sprint5open?: unknown }).__sprint5open = state.open
vi.mock('@/features/auth/client', () => ({ authClient: { authorizedRequest: state.request } }))
vi.mock('@/theme', () => ({ colors: new Proxy({}, { get: () => '#000' }) }))
vi.mock('@/components', () => ({ AppText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, Button: ({ title, onPress, disabled, accessibilityLabel }: { title: string; onPress: () => void; disabled?: boolean; accessibilityLabel?: string }) => <button aria-label={accessibilityLabel ?? title} onClick={onPress} disabled={disabled}>{title}</button> }))
vi.mock('@/components/MobileKit', () => ({
  useCopy: () => (en: string) => en,
  Panel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Chips: ({ options, onChange }: { options: { id: string; label: string; count?: number }[]; onChange: (v: string) => void }) => <div>{options.map((o) => <button key={o.id} onClick={() => onChange(o.id)}>{`tab:${o.label}`}</button>)}</div>,
  Field: ({ label, value, onChangeText, error }: { label: string; value: string; onChangeText: (v: string) => void; error?: string }) => <label>{label}<input aria-label={label} value={value} onChange={(e) => onChangeText(e.target.value)} />{error && <span role="alert">{error}</span>}</label>,
  DateField: ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
  SelectField: ({ label, value, options, onChange }: { label: string; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void }) => <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>,
  FormSheet: ({ visible, title, children, footer, onClose }: { visible: boolean; title: string; children: React.ReactNode; footer?: React.ReactNode; onClose: () => void }) => visible ? <section aria-label={title}>{children}{footer}<button onClick={onClose}>close sheet</button></section> : null,
}))
import { LiveMeetings } from '../../../mobile/src/native/LiveMeetings.tsx'
const future = (days: number, hour = 10) => { const d = new Date(Date.now() + days * 86400000); d.setUTCHours(hour - 2, 0, 0, 0); return d.toISOString() }
const meeting = (over: Record<string, unknown> = {}) => ({ id: 'm1', title: 'Design review', agenda: 'Prototype', type: 'ONLINE', startsAt: future(3), endsAt: future(3, 11), location: '', meetingUrl: 'https://meet.google.com/abc-defg-hij', status: 'PENDING', revision: 2, scheduleRevision: 1, seriesId: 'x', seriesIndex: 1, seriesSize: 2, cancelReason: '', projectId: 'p1', projectName: 'Robot Arm', organizer: { id: 'sup', fullName: 'Dr Supervisor' }, canManage: true, participants: [{ accountId: 's1', fullName: 'Student One', response: 'CHANGE_REQUESTED', note: 'Exam', proposedStartsAt: future(4), proposedEndsAt: future(4, 11) }], myResponse: 'PENDING', acceptedCount: 0, notes: [{ id: 'n1', visibility: 'PRIVATE', body: 'Private note', revision: 1, author: { id: 'sup', fullName: 'Dr Supervisor' }, mine: true }], ...over })
const request = (over: Record<string, unknown> = {}) => ({ id: 'r1', projectId: 'p1', projectName: 'Robot Arm', title: 'Need help', agenda: '', type: 'WORKSHOP', startsAt: future(5), endsAt: future(5, 11), occurrences: 2, status: 'CHANGES_PROPOSED', responseNote: 'Later', proposedStartsAt: future(6), proposedEndsAt: future(6, 11), proposedType: 'WORKSHOP', meetingId: 'm1', revision: 3, requestedBy: { id: 's1', fullName: 'Student One' }, supervisor: { id: 'sup', fullName: 'Dr Supervisor' }, ...over })
const option = { id: 'p1', name: 'Robot Arm', supervisors: [{ id: 'sup', fullName: 'Dr Supervisor' }], students: [{ id: 's1', fullName: 'Student One' }] }
beforeEach(() => {
  state.request.mockReset(); state.open.mockClear()
  state.request.mockImplementation(async (path: string, method?: string) => {
    if (path === '/meetings' && !method) return [meeting(), meeting({ id: 'm2', title: 'Old sync', status: 'CANCELLED', startsAt: future(-4), endsAt: future(-4, 11) })]
    if (path === '/meeting-requests') return [request()]
    if (path === '/meetings/options') return [option]
    if (path === '/meetings/m1') return meeting()
    if (path === '/communication/request-id') return { id: 'key' }
    return {}
  })
})
afterEach(cleanup)

it('supervisor schedules with a validated Meet link, manages notes, reschedules and cancels', async () => {
  render(<LiveMeetings role="supervisor" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Schedule meeting' }))
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Weekly sync' } })
  fireEvent.change(screen.getByLabelText('Meeting type'), { target: { value: 'ONLINE' } })
  fireEvent.change(screen.getByLabelText('Google Meet link (optional)'), { target: { value: 'https://zoom.us/1' } })
  expect(screen.getByRole('alert').textContent).toContain('meet.google.com')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect((await screen.findAllByText(/Google Meet links only/)).length).toBeGreaterThan(0)
  fireEvent.change(screen.getByLabelText('Google Meet link (optional)'), { target: { value: 'https://meet.google.com/abc-defg-hij' } })
  fireEvent.change(screen.getByLabelText('Weekly occurrences (1–26)'), { target: { value: '4' } })
  fireEvent.click(screen.getByRole('button', { name: 'Open Google Meet' }))
  expect(state.open).toHaveBeenCalledWith('https://meet.google.com/')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings', 'POST', expect.objectContaining({ requestId: 'key', projectId: 'p1', title: 'Weekly sync', type: 'ONLINE', occurrences: 4, meetingUrl: 'https://meet.google.com/abc-defg-hij' })))
  fireEvent.click(await screen.findByRole('button', { name: 'Design review, Pending' }))
  await screen.findByText('Private note')
  fireEvent.click(screen.getByRole('button', { name: 'Join online meeting' }))
  expect(state.open).toHaveBeenCalledWith('https://meet.google.com/abc-defg-hij')
  fireEvent.click(screen.getByRole('button', { name: 'Make public' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'PATCH', { expectedRevision: 1, visibility: 'PUBLIC' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'DELETE'))
  fireEvent.change(screen.getByLabelText('Note, apology or cancellation reason'), { target: { value: 'Shared agenda' } })
  fireEvent.click(screen.getByRole('button', { name: 'tab:Public — participants' }))
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes', 'POST', { visibility: 'PUBLIC', body: 'Shared agenda' }))
  fireEvent.change(screen.getByLabelText('Note, apology or cancellation reason'), { target: { value: 'Holiday' } })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel meeting' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/cancel', 'POST', { expectedRevision: 2, reason: 'Holiday' }))
  fireEvent.click(screen.getByRole('button', { name: 'Reschedule' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1', 'PATCH', expect.objectContaining({ expectedRevision: 2, meetingUrl: 'https://meet.google.com/abc-defg-hij' })))
})

it('supervisor accepts, proposes and declines requests', async () => {
  render(<LiveMeetings role="supervisor" />)
  fireEvent.click(await screen.findByRole('button', { name: 'tab:Requests' }))
  expect(screen.getByText('Later')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Suggest time' }))
  fireEvent.change(screen.getByLabelText('Explanation (optional)'), { target: { value: 'Try Monday' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/propose', 'POST', expect.objectContaining({ expectedRevision: 3, note: 'Try Monday' })))
  fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/decline', 'POST', { expectedRevision: 3, note: '' }))
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
  fireEvent.change(screen.getByLabelText('Location (optional)'), { target: { value: 'Lab 3' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/accept', 'POST', expect.objectContaining({ expectedRevision: 3, location: 'Lab 3', occurrences: 2 })))
})

it('student requests, responds, edits and withdraws, and sees conflicts', async () => {
  render(<LiveMeetings role="student" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Request meeting' }))
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Progress check' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests', 'POST', expect.objectContaining({ requestId: 'key', supervisorId: 'sup', title: 'Progress check' })))
  fireEvent.click(screen.getByRole('button', { name: 'tab:Invitations' }))
  fireEvent.click(screen.getByRole('button', { name: 'Design review, Pending' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', { expectedScheduleRevision: 1, response: 'ACCEPTED', note: '' }))
  fireEvent.change(screen.getByLabelText('Note, apology or cancellation reason'), { target: { value: 'Sick' } })
  fireEvent.click(screen.getByRole('button', { name: 'Apologize' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', { expectedScheduleRevision: 1, response: 'DECLINED', note: 'Sick' }))
  fireEvent.click(screen.getByRole('button', { name: 'Request change' }))
  fireEvent.change(screen.getByLabelText('Explanation (optional)'), { target: { value: 'Exam' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', expect.objectContaining({ response: 'CHANGE_REQUESTED', note: 'Exam', proposedStartsAt: expect.any(String) })))
  fireEvent.click(screen.getByRole('button', { name: 'tab:Requests' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1', 'PATCH', expect.objectContaining({ expectedRevision: 3, occurrences: 2 })))
  state.request.mockImplementationOnce(async () => { throw Object.assign(new Error(), { status: 409 }) })
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
  expect((await screen.findAllByText(/conflicts with another meeting/)).length).toBeGreaterThan(0)
})

it('shows calendar, cancelled, empty and error states', async () => {
  render(<LiveMeetings role="student" />)
  fireEvent.click(await screen.findByRole('button', { name: 'tab:Calendar' }))
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
  const day = screen.getAllByRole('button').find((b) => /, 1$/.test(b.getAttribute('aria-label') ?? ''))!
  fireEvent.click(day)
  expect(screen.getAllByText(/Design review|Old sync/).length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('button', { name: 'tab:Cancelled' }))
  expect(screen.getByText('Old sync')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'tab:Previous' }))
  expect(screen.getByText('No meetings here yet.')).toBeTruthy()
  cleanup()
  state.request.mockRejectedValue(Object.assign(new Error(), { status: 403 }))
  render(<LiveMeetings role="supervisor" />)
  await screen.findByText('You are not allowed to perform this action.')
  expect(screen.getByText('You do not supervise an active project.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
})
