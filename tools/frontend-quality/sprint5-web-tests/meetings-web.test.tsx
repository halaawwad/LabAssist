import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../../../shared/auth/web-session', () => ({ webClient: () => client }))
const client = { authorizedRequest: state.request }
import { MeetingsWeb } from '../../../shared/meetings/MeetingsWeb'
import { formatMeetingTime, monthGrid, palestineParts, palestineToIso, shiftMonth, MEET_URL_PATTERN } from '../../../shared/meetings/time'

const future = (days: number, hour = 10) => { const d = new Date(Date.now() + days * 86400000); d.setUTCHours(hour - 2, 0, 0, 0); return d.toISOString() }
const students = [{ accountId: 's1', fullName: 'Student One', role: 'STUDENT', response: 'ACCEPTED', note: '', respondedAt: null, proposedStartsAt: null, proposedEndsAt: null, proposedType: null }, { accountId: 's2', fullName: 'Student Two', role: 'STUDENT', response: 'PENDING', note: '', respondedAt: null, proposedStartsAt: null, proposedEndsAt: null, proposedType: null }]
const meeting = (over: Record<string, unknown> = {}) => ({ id: 'm1', title: 'Design review', agenda: 'Check the prototype', type: 'ONLINE', startsAt: future(3), endsAt: future(3, 11), location: '', meetingUrl: 'https://meet.google.com/abc-defg-hij', status: 'PENDING', revision: 1, scheduleRevision: 1, seriesId: null, seriesIndex: null, seriesSize: 1, requestId: null, cancelledAt: null, cancelReason: '', projectId: 'p1', projectName: 'Robot Arm', organizer: { id: 'sup', fullName: 'Dr Supervisor' }, canManage: false, participants: students, myResponse: 'PENDING', acceptedCount: 1, notes: [], revisions: [], ...over })
const request = (over: Record<string, unknown> = {}) => ({ id: 'r1', projectId: 'p1', projectName: 'Robot Arm', title: 'Need help', agenda: 'Wiring', type: 'WORKSHOP', startsAt: future(5), endsAt: future(5, 11), occurrences: null, status: 'PENDING', responseNote: '', proposedStartsAt: null, proposedEndsAt: null, proposedType: null, meetingId: null, revision: 1, createdAt: future(-1), respondedAt: null, requestedBy: { id: 's1', fullName: 'Student One' }, supervisor: { id: 'sup', fullName: 'Dr Supervisor' }, history: [], ...over })
const option = { id: 'p1', name: 'Robot Arm', supervisors: [{ id: 'sup', fullName: 'Dr Supervisor' }], students: [{ id: 's1', fullName: 'Student One' }, { id: 's2', fullName: 'Student Two' }] }
let meetings: unknown[], requests: unknown[], detail: Record<string, unknown>
beforeEach(() => {
  meetings = [meeting()]; requests = [request()]; detail = meeting()
  state.request.mockReset()
  state.request.mockImplementation(async (path: string, method?: string) => {
    if (path === '/meetings' && !method) return meetings
    if (path === '/meeting-requests' && !method) return requests
    if (path === '/meetings/options') return [option]
    if (path === '/meetings/m1' && !method) return detail
    if (path === '/communication/request-id') return { id: 'key' }
    if (path === '/communication/conversations') return [{ id: 'g1', kind: 'GROUP', name: 'Robot Arm team' }, { id: 'd1', kind: 'DIRECT' }]
    if (path === '/meeting-requests/r1/accept') return { meetingIds: ['m1'] }
    if (path === '/meetings' && method === 'POST') return { id: 'm1' }
    return {}
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('converts Palestine local time across daylight saving and builds Saturday-first months', () => {
  expect(palestineToIso('2026-07-01', '10:00')).toBe('2026-07-01T07:00:00.000Z')
  expect(palestineToIso('2026-01-15', '10:00')).toBe('2026-01-15T08:00:00.000Z')
  expect(palestineToIso('2026-02-30', '10:00')).toBeNull()
  expect(palestineParts('2026-07-01T07:00:00.000Z')).toEqual({ date: '2026-07-01', time: '10:00' })
  const grid = monthGrid('2026-12'); expect(grid.length % 7).toBe(0); expect(new Date(`${grid[0]}T00:00:00Z`).getUTCDay()).toBe(6)
  expect(shiftMonth('2026-12', 1)).toBe('2027-01'); expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  expect(formatMeetingTime('2026-07-01T07:00:00.000Z', '2026-07-01T08:00:00.000Z')).toContain('10:00')
  expect(MEET_URL_PATTERN.test('https://meet.google.com/abc-defg-hij')).toBe(true)
  expect(MEET_URL_PATTERN.test('http://meet.google.com/abc-defg-hij')).toBe(false)
  expect(MEET_URL_PATTERN.test('https://evil.example/meet.google.com/abc-defg-hij')).toBe(false)
})

it('lets a student accept, decline with a reason and request changes', async () => {
  render(<MeetingsWeb env={{ DEV: true }} role="student" />)
  fireEvent.click(await screen.findByRole('button', { name: /Invitations \(1\)/ }))
  fireEvent.click(screen.getByRole('button', { name: /Design review/ }))
  await screen.findByRole('link', { name: 'Join online meeting' })
  expect(screen.getByText(/1\/2 accepted/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', { expectedScheduleRevision: 1, response: 'ACCEPTED', note: '' }))
  await screen.findByText('You accepted the meeting.')
  fireEvent.click(screen.getByRole('button', { name: 'Decline / apologize' }))
  fireEvent.change(within(screen.getByRole('dialog', { name: 'Apology or reason (shared with the supervisor)' })).getByRole('textbox'), { target: { value: 'Busy that day' } })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Apology or reason (shared with the supervisor)' })).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', { expectedScheduleRevision: 1, response: 'DECLINED', note: 'Busy that day' }))
  fireEvent.click(screen.getByRole('button', { name: 'Request changes' }))
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Exam' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/respond', 'POST', expect.objectContaining({ response: 'CHANGE_REQUESTED', note: 'Exam', proposedStartsAt: expect.any(String), proposedType: 'ONLINE' })))
})

it('shows the conflict message when the server rejects a response', async () => {
  state.request.mockImplementation(async (path: string, method?: string) => {
    if (method === 'POST') throw Object.assign(new Error('conflict'), { status: 409 })
    if (path === '/meetings') return meetings
    if (path === '/meeting-requests') return requests
    if (path === '/meetings/options') return [option]
    if (path === '/meetings/m1') return detail
    return {}
  })
  render(<MeetingsWeb env={{ DEV: true }} role="student" />)
  fireEvent.click(await screen.findByRole('button', { name: /Upcoming/ }))
  fireEvent.click(screen.getByRole('button', { name: /Design review/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }))
  expect((await screen.findByRole('alert')).textContent).toContain('changed or is closed')
})

it('lets a student request a meeting for the group and withdraw it', async () => {
  render(<MeetingsWeb env={{ DEV: true }} role="student" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Request meeting' }))
  const dialog = screen.getByRole('dialog', { name: 'Request a meeting' })
  fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Progress check' } })
  fireEvent.change(within(dialog).getByLabelText('Weekly occurrences (1 = single meeting, up to 26)'), { target: { value: '3' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests', 'POST', expect.objectContaining({ requestId: 'key', projectId: 'p1', supervisorId: 'sup', title: 'Progress check', occurrences: 3, startsAt: expect.any(String) })))
  await screen.findByText('Meeting request sent.')
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/withdraw', 'POST', { expectedRevision: 1 }))
})

it('lets a supervisor schedule an online meeting and validates the Meet link', async () => {
  render(<MeetingsWeb env={{ DEV: true }} role="supervisor" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Schedule meeting' }))
  const dialog = screen.getByRole('dialog', { name: 'Schedule a meeting' })
  expect(within(dialog).getByText(/Student One, Student Two/)).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Weekly sync' } })
  fireEvent.change(within(dialog).getByLabelText('Meeting type'), { target: { value: 'ONLINE' } })
  fireEvent.change(within(dialog).getByLabelText('Google Meet link (optional)'), { target: { value: 'https://zoom.us/j/1' } })
  expect(within(dialog).getByRole('alert').textContent).toContain('meet.google.com')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(document.body.textContent).toContain('online links must be Google Meet links'))
  fireEvent.change(within(dialog).getByLabelText('Google Meet link (optional)'), { target: { value: 'https://meet.google.com/abc-defg-hij' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings', 'POST', expect.objectContaining({ requestId: 'key', projectId: 'p1', title: 'Weekly sync', type: 'ONLINE', meetingUrl: 'https://meet.google.com/abc-defg-hij' })))
})

it('lets a supervisor reschedule, share the link, cancel and manage notes', async () => {
  detail = meeting({ canManage: true, myResponse: null, notes: [{ id: 'n1', visibility: 'PRIVATE', body: 'My private note', revision: 1, createdAt: future(-1), updatedAt: future(-1), author: { id: 'sup', fullName: 'Dr Supervisor' }, mine: true }], revisions: [{ revision: 1, scheduleRevision: 1, title: 'Design review', type: 'ONLINE', startsAt: future(2), endsAt: future(2, 11), status: 'SCHEDULED', createdAt: future(-1) }, { revision: 2, scheduleRevision: 2, title: 'Design review', type: 'ONLINE', startsAt: future(3), endsAt: future(3, 11), status: 'SCHEDULED', createdAt: future(-1) }] })
  meetings = [detail]
  render(<MeetingsWeb env={{ DEV: true }} role="supervisor" />)
  fireEvent.click(await screen.findByRole('button', { name: /Upcoming/ }))
  fireEvent.click(screen.getByRole('button', { name: /Design review/ }))
  await screen.findByText('My private note')
  expect(screen.getByText('Schedule history')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Share link in Messages' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Robot Arm team' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/communication/groups/g1/messages', 'POST', expect.objectContaining({ requestId: 'key', body: expect.stringContaining('https://meet.google.com/abc-defg-hij') })))
  fireEvent.click(screen.getByRole('button', { name: 'Make public' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'PATCH', { expectedRevision: 1, visibility: 'PUBLIC' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.change(within(screen.getByRole('dialog', { name: 'Edit note' })).getByRole('textbox'), { target: { value: 'Busy that day' } })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit note' })).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'PATCH', { expectedRevision: 1, body: 'Busy that day' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes/n1', 'DELETE'))
  fireEvent.change(screen.getByLabelText('New note'), { target: { value: 'Shared agenda' } })
  fireEvent.change(screen.getByLabelText('Note visibility'), { target: { value: 'PUBLIC' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/notes', 'POST', { visibility: 'PUBLIC', body: 'Shared agenda' }))
  fireEvent.click(screen.getByRole('button', { name: 'Reschedule / edit' }))
  const dialog = screen.getByRole('dialog', { name: 'Change meeting' })
  expect(within(dialog).getByText(/returns the meeting to Pending/)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1', 'PATCH', expect.objectContaining({ expectedRevision: 1, meetingUrl: 'https://meet.google.com/abc-defg-hij' })))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel meeting' }))
  fireEvent.change(within(screen.getByRole('dialog', { name: 'Cancellation reason (shared with students)' })).getByRole('textbox'), { target: { value: 'Busy that day' } })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Cancellation reason (shared with students)' })).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meetings/m1/cancel', 'POST', { expectedRevision: 1, reason: 'Busy that day' }))
})

it('lets a supervisor accept, propose and decline group requests', async () => {
  render(<MeetingsWeb env={{ DEV: true }} role="supervisor" />)
  fireEvent.click(await screen.findByRole('button', { name: /Requests \(1\)/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Suggest another time' }))
  let dialog = screen.getByRole('dialog', { name: 'Suggest another time' })
  fireEvent.change(within(dialog).getByLabelText('Explanation for the group (optional)'), { target: { value: 'Later is better' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/propose', 'POST', expect.objectContaining({ expectedRevision: 1, note: 'Later is better', type: 'WORKSHOP' })))
  fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
  fireEvent.change(within(screen.getByRole('dialog', { name: 'Reason for declining (shared with the group)' })).getByRole('textbox'), { target: { value: 'Busy that day' } })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Reason for declining (shared with the group)' })).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/decline', 'POST', { expectedRevision: 1, note: 'Busy that day' }))
  fireEvent.click(screen.getByRole('button', { name: 'Accept & schedule' }))
  dialog = screen.getByRole('dialog', { name: 'Accept and schedule request' })
  fireEvent.change(within(dialog).getByLabelText('Workshop area (optional)'), { target: { value: 'Lab 3' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/meeting-requests/r1/accept', 'POST', expect.objectContaining({ expectedRevision: 1, location: 'Lab 3', occurrences: 1 })))
})

it('renders the calendar, empty and error states', async () => {
  meetings = [meeting({ status: 'CANCELLED', cancelReason: 'Holiday', startsAt: future(-3), endsAt: future(-3, 11) })]; requests = []
  render(<MeetingsWeb env={{ DEV: true }} role="student" />)
  await screen.findByRole('grid')
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
  fireEvent.click(screen.getByRole('button', { name: 'Today' }))
  fireEvent.click(screen.getByRole('button', { name: /Requests/ }))
  expect(screen.getByText('Your group has not requested any meetings.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Previous$/ }))
  expect(screen.getByText('No meetings here yet.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Cancelled/ }))
  fireEvent.click(screen.getByRole('button', { name: /Design review/ }))
  detail = meetings[0] as Record<string, unknown>
  cleanup()
  state.request.mockRejectedValue(Object.assign(new Error('down'), { status: 500 }))
  render(<MeetingsWeb env={{ DEV: true }} role="supervisor" />)
  expect((await screen.findByRole('alert')).textContent).toContain('Unable to complete')
  expect(screen.getByText(/do not supervise an active project/)).toBeTruthy()
})
