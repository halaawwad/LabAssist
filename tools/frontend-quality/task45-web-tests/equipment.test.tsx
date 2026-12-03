import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn(), navigate: vi.fn(), language: 'en' }))
vi.mock('react-router-dom', () => ({ useNavigate: () => state.navigate }))
vi.mock('lucide-react', () => ({ PackageCheck: () => null }))
vi.mock('../../../shared/auth/web-session', () => ({ webClient: () => ({ authorizedRequest: state.request }) }))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext', () => ({ useI18n: () => ({ language: state.language }) }))
vi.mock('../../../frontend/workshop/src/components/PageHeader', () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }))
import { HandoverPage } from '../../../frontend/workshop/src/pages/HandoverPage'
import { MyGroupEquipment } from '../../../frontend/student/src/components/MyGroupEquipment'
const group = { id: 'g', name: 'Group A', projectNumber: 'P1', termId: 't', termName: 'Term', handoverId: null, issuedAt: null, legacyRecords: false, status: 'NOT_ISSUED', members: [{ id: 's', name: 'Student', status: 'ACTIVE' }], items: ['Multimeter', 'Hot Glue Gun', 'Wire Cutter'].map(name => ({ name, status: 'NOT_ISSUED', returnedAt: null })) }
beforeEach(() => { state.language = 'en'; state.request.mockReset(); state.request.mockImplementation(async (path: string) => path.endsWith('request-id') ? { id: 'request' } : path === '/workshop-equipment' ? [group] : {}); vi.spyOn(window, 'confirm').mockReturnValue(true) })
afterEach(() => { cleanup(); document.documentElement.lang = ''; document.documentElement.dir = ''; vi.restoreAllMocks() })
it('manager filters groups and confirms a fixed-kit handover', async () => {
  const { container } = render(<HandoverPage />); await screen.findByText('Group A');
  expect(container.querySelectorAll('img')).toHaveLength(3)
  fireEvent.change(screen.getByLabelText('Search group'), { target: { value: 'missing' } }); expect(screen.getByText('No groups found.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Search group'), { target: { value: '' } }); fireEvent.click(screen.getByRole('button', { name: 'Hand Over Equipment' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/workshop-equipment/g/handover', 'POST', { requestId: 'request' }))
})
it('student sees their group and progress without mutation controls', async () => {
  const { container } = render(<MyGroupEquipment />); await screen.findByText('Group A'); expect(screen.getByText(/0\/3/)).toBeTruthy(); expect(container.querySelectorAll('img')).toHaveLength(3); expect(screen.queryByRole('button', { name: 'Hand Over Equipment' })).toBeNull()
})
it('manager sends selected partial returns', async () => {
  state.request.mockImplementation(async (path: string) => path.endsWith('request-id') ? { id: 'request' } : path === '/workshop-equipment' ? [{ ...group, handoverId: 'h', status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }] : {})
  render(<HandoverPage />); await screen.findByText('Group A'); fireEvent.click(screen.getByLabelText('Select Multimeter')); fireEvent.click(screen.getByRole('button', { name: 'Record return' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/workshop-equipment/g/returns', 'POST', { requestId: 'request', items: ['Multimeter'] }))
})

it('filters historical semesters and retries failed loads', async () => {
  let tries = 0
  state.request.mockImplementation(async (path: string) => path === '/workshop-equipment' ? (++tries === 1 ? Promise.reject(new Error('offline')) : [group, { ...group, id: 'old', name: 'Old Group', projectNumber: 'P2', termId: 'old-term', termName: 'Previous semester' }]) : {})
  render(<HandoverPage />); await screen.findByRole('alert'); fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await screen.findByText('Old Group')
  fireEvent.change(screen.getByLabelText('Semester'), { target: { value: 'old-term' } }); expect(screen.queryByText('Group A')).toBeNull(); expect(screen.getByText('Old Group')).toBeTruthy()
})


it('opens an editable reminder for the selected eligible student without sending', async () => {
  state.request.mockImplementation(async (path: string) => path === '/messages/equipment-reminder' ? { id: 'chat-1', outstanding: ['Wire Cutter'] } : path === '/workshop-equipment' ? [{ ...group, status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }] : {})
  render(<HandoverPage />); await screen.findByText('Group A')
  fireEvent.change(screen.getByLabelText('Reminder recipient'), { target: { value: 's' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send Reminder' }))
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/messages/equipment-reminder', 'POST', { projectId: 'g', studentId: 's' }))
  expect(state.navigate.mock.calls[0][0]).toContain('chat=chat-1')
  expect(decodeURIComponent(state.navigate.mock.calls[0][0])).toContain('Wire+Cutter')
  expect(state.request.mock.calls.some(call => call[0] === '/messages/chat-1')).toBe(false)
})
it('filters by status and cancels a handover without making a request', async () => {
  render(<HandoverPage />); await screen.findByText('Group A')
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'ISSUED' } }); expect(screen.getByText('No groups found.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'NOT_ISSUED' } }); vi.mocked(window.confirm).mockReturnValue(false)
  fireEvent.click(screen.getByRole('button', { name: 'Hand Over Equipment' }))
  expect(state.request.mock.calls.some(c => c[1] === 'POST')).toBe(false)
})
it('handles failed reminder opening and retry', async () => {
  state.request.mockImplementation(async (path: string) => path === '/workshop-equipment' ? [{ ...group, status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }] : Promise.reject(new Error('offline')))
  render(<HandoverPage />); await screen.findByText('Group A'); fireEvent.change(screen.getByLabelText('Reminder recipient'), { target: { value: 's' } }); fireEvent.click(screen.getByRole('button', { name: 'Send Reminder' }))
  expect(await screen.findByText(/Could not open the conversation/)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await screen.findByText('Group A')
})
it('student retries an unsuccessful equipment request', async () => {
  let attempts = 0
  state.request.mockImplementation(async () => { if (++attempts === 1) throw new Error('offline'); return [] })
  render(<MyGroupEquipment />); await screen.findByText(/Could not load equipment/); fireEvent.click(screen.getByRole('button', { name: 'Retry' })); expect(await screen.findByText('No group found.')).toBeTruthy()
})
it('shows Arabic equipment states, historical dates, and blocks legacy kit handover', async () => {
  state.language = 'ar'; document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'
  state.request.mockResolvedValue([{ ...group, projectNumber: null, legacyRecords: true, status: 'NOT_ISSUED', issuedAt: '2026-01-01', items: group.items.map(i => ({ ...i, status: 'RETURNED', returnedAt: '2026-01-02' })) }])
  const { container, unmount } = render(<HandoverPage />); await screen.findAllByText('Group A'); expect(container.querySelector('[dir="rtl"]')).toBeTruthy()
  expect((screen.getByRole('button', { name: /تسليم المعدات/ }) as HTMLButtonElement).disabled).toBe(true)
  unmount(); render(<MyGroupEquipment />); await screen.findByText('Group A'); expect(screen.getByText(/3\/3/)).toBeTruthy()
})
it('shows individual returned and outstanding statuses and dates in both languages', async () => {
  const partial = { ...group, status: 'PARTIALLY_RETURNED', issuedAt: '2026-01-01', items: [{ name: 'Multimeter', status: 'RETURNED', returnedAt: '2026-01-02' }, { name: 'Wire Cutter', status: 'NOT_RETURNED', returnedAt: null }, { name: 'Hot Glue Gun', status: 'NOT_RETURNED', returnedAt: null }] }
  state.request.mockResolvedValue([partial]); const { unmount } = render(<MyGroupEquipment />); await screen.findByText('Group A'); expect(screen.getByText(/1\/3/)).toBeTruthy(); unmount()
  document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; render(<MyGroupEquipment />); await screen.findByText('Group A'); expect(screen.getByText(/1\/3/)).toBeTruthy()
})
it('deselects returns and displays save failures without mutating equipment', async () => {
  state.request.mockImplementation(async (path: string) => path === '/workshop-equipment' ? [{ ...group, status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }] : path.endsWith('request-id') ? { id: 'request' } : Promise.reject(new Error('offline')))
  render(<HandoverPage />); await screen.findByText('Group A')
  const checkbox = screen.getByLabelText('Select Multimeter'); fireEvent.click(checkbox); fireEvent.click(checkbox)
  expect((screen.getByRole('button', { name: 'Record return' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(checkbox); fireEvent.click(screen.getByRole('button', { name: 'Record return' })); expect(await screen.findByText(/Could not save changes/)).toBeTruthy()
})
