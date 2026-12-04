import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../../../shared/auth/web-session', () => ({ webClient: () => client }))
const client = { authorizedRequest: state.request }
import { MeetingDetailBody, MeetingFormBody, meetingFormHeading, meetingTypeLabel, statusLabel } from '../../../shared/meetings/MeetingPanels'
import { meetingErrorText, toWindow, useMeetings, type Meetings } from '../../../shared/meetings/useMeetings'
import { MEETING_NOTIFICATION_KINDS, isMeetingNotification, meetingNotificationTitle } from '../../../shared/meetings/notifications'

const future = (days: number, hour = 10) => { const d = new Date(Date.now() + days * 86400000); d.setUTCHours(hour - 2, 0, 0, 0); return d.toISOString() }
const students = [
  { accountId: 's1', fullName: 'Student One', role: 'STUDENT', response: 'ACCEPTED', note: '', respondedAt: null, proposedStartsAt: null, proposedEndsAt: null, proposedType: null },
  { accountId: 's2', fullName: 'Student Two', role: 'STUDENT', response: 'CHANGE_REQUESTED', note: 'Exam that day', respondedAt: null, proposedStartsAt: future(4), proposedEndsAt: future(4, 11), proposedType: 'ONLINE' },
]
const note = (over: Record<string, unknown> = {}) => ({ id: 'n1', visibility: 'PRIVATE', body: 'Bring the logs', revision: 2, createdAt: future(-1), updatedAt: future(-1), author: { id: 'me', fullName: 'Me' }, mine: true, ...over })
const meeting = (over: Record<string, unknown> = {}) => ({ id: 'm1', title: 'Design review', agenda: 'Check the prototype', type: 'ONLINE', startsAt: future(3), endsAt: future(3, 11), location: '', meetingUrl: 'https://meet.google.com/abc-defg-hij', status: 'PENDING', revision: 1, scheduleRevision: 1, seriesId: 'series', seriesIndex: 1, seriesSize: 3, requestId: null, cancelledAt: null, cancelReason: '', projectId: 'p1', projectName: 'Robot Arm', organizer: { id: 'sup', fullName: 'Dr Supervisor' }, canManage: true, participants: students, myResponse: 'PENDING', acceptedCount: 1, notes: [note(), note({ id: 'n2', visibility: 'PUBLIC', mine: false, author: { id: 'x', fullName: 'Student Two' }, body: 'Shared plan' })], revisions: [{ revision: 1, scheduleRevision: 1, title: 'Design review', type: 'ONLINE', startsAt: future(2), endsAt: future(2, 11), status: 'PENDING', createdAt: future(-2) }, { revision: 2, scheduleRevision: 2, title: 'Design review', type: 'ONLINE', startsAt: future(3), endsAt: future(3, 11), status: 'PENDING', createdAt: future(-1) }], ...over })
const request = (over: Record<string, unknown> = {}) => ({ id: 'r1', projectId: 'p1', projectName: 'Robot Arm', title: 'Need help', agenda: 'Wiring', type: 'WORKSHOP', startsAt: future(5), endsAt: future(5, 11), occurrences: 2, status: 'CHANGES_PROPOSED', responseNote: '', proposedStartsAt: future(6), proposedEndsAt: future(6, 11), proposedType: 'SUPERVISOR_OFFICE', meetingId: null, revision: 4, createdAt: future(-1), respondedAt: null, requestedBy: { id: 's1', fullName: 'Student One' }, supervisor: { id: 'sup', fullName: 'Dr Supervisor' }, history: [], ...over })
const option = { id: 'p1', name: 'Robot Arm', supervisors: [{ id: 'sup', fullName: 'Dr Supervisor' }], students: [{ id: 's1', fullName: 'Student One' }, { id: 's2', fullName: 'Student Two' }] }
let detail: Record<string, unknown>

beforeEach(() => {
  detail = meeting()
  state.request.mockReset()
  state.request.mockImplementation(async (path: string, method?: string) => {
    if (path === '/meetings' && !method) return [meeting()]
    if (path === '/meeting-requests' && !method) return [request()]
    if (path === '/meetings/options') return [option]
    if (path === '/meetings/m1' && !method) return detail
    if (path === '/communication/request-id') return { id: 'key' }
    if (path === '/communication/conversations') return [{ id: 'g1', kind: 'GROUP', name: 'Robot Arm team' }, { id: 'g2', kind: 'GROUP', title: 'Titled group' }, { id: 'g3', kind: 'GROUP' }, { id: 'd1', kind: 'DIRECT' }]
    if (path === '/meeting-requests/r1/accept') return { meetingIds: ['m1'] }
    if (path === '/meetings' && method === 'POST') return { id: 'm1' }
    return {}
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

let api: Meetings
function Harness({ role, chat = true }: { role: 'student' | 'supervisor'; chat?: boolean }) {
  const mt = useMeetings({ env: { DEV: true }, role })
  api = mt
  const [closed, setClosed] = React.useState(0)
  return (
    <div>
      <p>{mt.notice}</p>
      {mt.error && <p role="status">{mt.error}</p>}
      <span>closed {closed}</span>
      <span>heading {meetingFormHeading(mt)}</span>
      {mt.detail && <MeetingDetailBody mt={mt} meeting={mt.detail} onClose={() => setClosed((n) => n + 1)} onOpenChat={chat ? () => setClosed((n) => n + 10) : undefined} />}
      <MeetingFormBody mt={mt} onCancel={() => mt.setForm(null)} />
    </div>
  )
}
const ready = async () => { await waitFor(() => expect(api?.loading).toBe(false)); }
const promptSave = (title: string, value: string) => {
  const dialog = screen.getByRole('dialog', { name: title })
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
}

it('labels meeting types, statuses, errors and notification kinds', () => {
  expect(meetingTypeLabel('ONLINE')).toBe('Online Meeting'); expect(meetingTypeLabel(null)).toBe('Unspecified')
  expect(statusLabel('CHANGE_REQUESTED')).toBe('Change requested')
  expect(meetingErrorText({ status: 409 }, 'schedule')).toContain('conflicts'); expect(meetingErrorText({ status: 409 }, 'x')).toContain('changed')
  expect(meetingErrorText({ status: 400 }, 'x')).toContain('Google Meet'); expect(meetingErrorText({ status: 403 }, 'x')).toContain('not allowed')
  expect(meetingErrorText({ status: 401 }, 'x')).toContain('expired'); expect(meetingErrorText(new Error('x'), 'x')).toContain('connection')
  expect(() => toWindow({ date: '2026-02-30', start: '10:00', end: '11:00' })).toThrow()
  expect(MEETING_NOTIFICATION_KINDS).toContain('MEETING_REMINDER')
  expect(isMeetingNotification('MEETING_INVITE')).toBe(true); expect(isMeetingNotification('OTHER')).toBe(false); expect(isMeetingNotification(null)).toBe(false)
  expect(meetingNotificationTitle('MEETING_INVITE', 'en')).toBe('Meeting invitation')
  expect(meetingNotificationTitle('MEETING_INVITE', 'ar')).toBe('دعوة لاجتماع')
  expect(meetingNotificationTitle('MEETING_REMINDER', 'both', { reminder: '15M' })).toContain('15 minutes')
  expect(meetingNotificationTitle('MEETING_REMINDER', 'en', { reminder: '24H' })).toBe('Meeting tomorrow')
})

it('lets a student answer, apologize, request a change and manage notes in the original detail layout', async () => {
  render(<Harness role="student" />)
  await ready(); act(() => api.select('m1'))
  await screen.findByRole('link', { name: 'Join online meeting' })
  expect(screen.getByText(/Weekly 1\/3/)).toBeTruthy()
  expect(screen.getByText(/Exam that day/, { selector: 'li' })).toBeTruthy()
  expect(screen.getByText(/suggests/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Accept$/ }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', { expectedScheduleRevision: 1, response: 'ACCEPTED', note: '' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Apologize' }))
  promptSave('Apology or reason (shared with the supervisor)', 'Sick')
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', { expectedScheduleRevision: 1, response: 'DECLINED', note: 'Sick' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Request changes' }))
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-01-05' } })
  fireEvent.change(screen.getByLabelText('Start'), { target: { value: '09:00' } })
  fireEvent.change(screen.getByLabelText('End'), { target: { value: '10:00' } })
  fireEvent.change(screen.getByLabelText('Meeting type'), { target: { value: 'WORKSHOP' } })
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Exam' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', expect.objectContaining({ response: 'CHANGE_REQUESTED', note: 'Exam', proposedType: 'WORKSHOP', proposedStartsAt: '2027-01-05T07:00:00.000Z' })))
  fireEvent.click(await screen.findByRole('button', { name: 'Request changes' }))
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', expect.not.objectContaining({ proposedStartsAt: expect.anything() })))
  fireEvent.click(await screen.findByRole('button', { name: 'Request changes' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull()

  fireEvent.change(screen.getByLabelText('New note'), { target: { value: 'Decisions' } })
  fireEvent.change(screen.getByLabelText('Note visibility'), { target: { value: 'PUBLIC' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes', 'POST', { visibility: 'PUBLIC', body: 'Decisions' }))
  fireEvent.click(await screen.findByRole('button', { name: /Edit/ }))
  promptSave('Edit note', 'Updated')
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'PATCH', { expectedRevision: 2, body: 'Updated' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Make public' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'PATCH', { expectedRevision: 2, visibility: 'PUBLIC' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'DELETE'))
  fireEvent.click(screen.getByRole('button', { name: /Open Chat/ }))
  expect(screen.getByText('closed 10')).toBeTruthy()
  expect(screen.getByText(/Schedule history/)).toBeTruthy()
})

it('shows cancelled, link-less and public-note states', async () => {
  detail = meeting({ status: 'CANCELLED', cancelReason: 'Lab closed', meetingUrl: null, seriesId: null, notes: [note({ visibility: 'PUBLIC' })], revisions: [] })
  render(<Harness role="student" chat={false} />)
  await ready(); act(() => api.select('m1'))
  await screen.findByText('Cancelled: Lab closed')
  expect(screen.queryByRole('button', { name: 'Apologize' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Make private' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'PATCH', { expectedRevision: 2, visibility: 'PRIVATE' }))
  cleanup()
  detail = meeting({ meetingUrl: null, type: 'WORKSHOP', location: 'Bench 4', notes: [], participants: [], acceptedCount: 0 })
  render(<Harness role="student" />)
  await ready(); act(() => api.select('m1'))
  await screen.findByText(/Bench 4/)
  expect(screen.getByText('No notes yet.')).toBeTruthy()
  cleanup()
  detail = meeting({ meetingUrl: null, status: 'CANCELLED', cancelReason: '' })
  render(<Harness role="supervisor" />)
  await ready(); act(() => api.select('m1'))
  await screen.findByText('Cancelled.')
  cleanup()
  detail = meeting({ meetingUrl: null })
  render(<Harness role="supervisor" />)
  await ready(); act(() => api.select('m1'))
  await screen.findByText(/will share the Google Meet link\./)
})

it('lets a supervisor share the Meet link, cancel and reschedule', async () => {
  render(<Harness role="supervisor" />)
  await ready(); act(() => api.select('m1'))
  fireEvent.click(await screen.findByRole('button', { name: /Share link/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Titled group' }))
  expect(screen.getByRole('button', { name: 'Group' })).toBeTruthy()
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/groups/g2/messages', 'POST', expect.objectContaining({ requestId: 'key', body: expect.stringContaining('https://meet.google.com/abc-defg-hij') })))
  fireEvent.click(await screen.findByRole('button', { name: /Share link/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Close' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel Meeting' }))
  promptSave('Cancellation reason (shared with students)', 'Holiday')
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/cancel', 'POST', { expectedRevision: 1, reason: 'Holiday' }))
  fireEvent.click(await screen.findByRole('button', { name: /Reschedule/ }))
  expect(screen.getByText('closed 1')).toBeTruthy()
  expect(screen.getByText('heading Edit Meeting')).toBeTruthy()
  expect(screen.getByText(/returns the meeting to Pending/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Start'), { target: { value: '12:00' } })
  fireEvent.change(screen.getByLabelText('End'), { target: { value: '13:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Meeting' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1', 'PATCH', expect.objectContaining({ expectedRevision: 1, type: 'ONLINE', meetingUrl: 'https://meet.google.com/abc-defg-hij' })))
})

it('shows the empty share list when no groups exist or loading fails', async () => {
  render(<Harness role="supervisor" />)
  await ready(); act(() => api.select('m1'))
  state.request.mockImplementation(async (path: string) => { if (path === '/communication/conversations') throw new Error('offline'); return path === '/meetings/m1' ? detail : path === '/meetings/options' ? [option] : [] })
  fireEvent.click(await screen.findByRole('button', { name: /Share link/ }))
  await screen.findByText('No group conversations available.')
})

it('schedules weekly meetings in every type with the original form', async () => {
  render(<Harness role="supervisor" />)
  await ready()
  act(() => api.openCreate())
  expect(screen.getByText('heading Schedule Meeting')).toBeTruthy()
  expect(screen.getByText(/Invites the whole group: Student One, Student Two/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Meeting title'), { target: { value: 'Weekly sync' } })
  fireEvent.click(screen.getByRole('button', { name: 'Workshop' }))
  fireEvent.change(screen.getByLabelText('Workshop area (optional)'), { target: { value: 'Bench 2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Supervisor Office' }))
  expect(screen.getByLabelText('Office (optional)')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Online Meeting' }))
  fireEvent.change(screen.getByLabelText(/Google Meet link/), { target: { value: 'https://zoom.us/x' } })
  expect(screen.getByRole('alert').textContent).toContain('meet.google.com')
  fireEvent.click(screen.getByRole('button', { name: 'Save Meeting' }))
  await waitFor(() => expect(api.error).toContain('Google Meet links'))
  fireEvent.change(screen.getByLabelText(/Google Meet link/), { target: { value: 'https://meet.google.com/abc-defg-hij' } })
  fireEvent.change(screen.getByLabelText('Repeat weekly'), { target: { value: '4' } })
  fireEvent.change(screen.getByLabelText('Agenda'), { target: { value: 'Status' } })
  fireEvent.change(screen.getByLabelText('Date (Palestine time)'), { target: { value: '2027-01-05' } })
  fireEvent.change(screen.getByLabelText('Project group'), { target: { value: 'p1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Meeting' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings', 'POST', expect.objectContaining({ requestId: 'key', projectId: 'p1', title: 'Weekly sync', type: 'ONLINE', occurrences: 4, meetingUrl: 'https://meet.google.com/abc-defg-hij', agenda: 'Status' })))
  await waitFor(() => expect(api.form).toBeNull())
  expect(api.selected).toBe('m1')
})

it('accepts, proposes and declines group requests', async () => {
  render(<Harness role="supervisor" />)
  await ready()
  const r = api.requests[0]!
  act(() => api.acceptRequest(r))
  expect(screen.getByText('heading Accept and Schedule')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Note for the group (optional)'), { target: { value: 'See you' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Meeting' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/accept', 'POST', expect.objectContaining({ expectedRevision: 4, type: 'SUPERVISOR_OFFICE', occurrences: 2, note: 'See you' })))
  act(() => api.proposeRequest(r))
  expect(screen.getByText('heading Suggest Another Time')).toBeTruthy()
  expect(screen.queryByLabelText('Meeting title')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Save Meeting' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/propose', 'POST', expect.objectContaining({ expectedRevision: 4, type: 'WORKSHOP' })))
  await act(async () => { await api.declineRequest(r, 'No slot') })
  expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/decline', 'POST', { expectedRevision: 4, note: 'No slot' })
  act(() => api.setForm(null))
  expect(screen.getByText('heading')).toBeTruthy()
})

it('lets students request, update and withdraw meetings', async () => {
  render(<Harness role="student" />)
  await ready()
  act(() => api.openRequest())
  expect(screen.getByText('heading Request Meeting')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Supervisor'), { target: { value: 'sup' } })
  fireEvent.change(screen.getByLabelText('Project group'), { target: { value: 'p1' } })
  fireEvent.change(screen.getByLabelText('Meeting title'), { target: { value: 'Progress check' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send Request' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests', 'POST', expect.objectContaining({ requestId: 'key', supervisorId: 'sup', title: 'Progress check' })))
  const r = api.requests[0]!
  act(() => api.adoptRequest(r))
  expect(screen.getByText('heading Update Meeting Request')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Cancel/ }))
  expect(api.form).toBeNull()
  act(() => api.adoptRequest(request({ status: 'PENDING', proposedStartsAt: null, proposedEndsAt: null, proposedType: null, occurrences: null })))
  fireEvent.click(screen.getByRole('button', { name: 'Send Request' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1', 'PATCH', expect.objectContaining({ expectedRevision: 4, occurrences: 1, type: 'WORKSHOP' })))
  await act(async () => { await api.withdrawRequest(r) })
  expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/withdraw', 'POST', { expectedRevision: 4 })
  expect(await api.submit()).toBe(false)
})

it('reports load failures and lost detail, then clears notices', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    render(<Harness role="student" />)
    await ready()
    await act(async () => { await api.withdrawRequest(api.requests[0]!) })
    expect(screen.getByText('Request withdrawn.')).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(5100) })
    expect(screen.queryByText('Request withdrawn.')).toBeNull()
    state.request.mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }))
    act(() => api.select('m1'))
    await screen.findByText('You are not allowed to perform this action.')
    await act(async () => { await api.reload() })
    await act(async () => { await api.reloadDetail() })
    act(() => api.select(''))
    await act(async () => { await api.reloadDetail() })
  } finally { vi.useRealTimers() }
})
