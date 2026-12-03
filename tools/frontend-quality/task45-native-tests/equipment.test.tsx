import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn(), navigate: vi.fn(), arabic: false }))
vi.mock('@/components', () => ({ AppText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => <button disabled={disabled} onClick={onPress}>{title}</button> }))
vi.mock('@/components/MobileKit', () => ({
 useCopy: () => (en: string, ar: string) => state.arabic ? ar : en,
 Panel: ({ title, children }: { title?: string; children: React.ReactNode }) => <section><h2>{title}</h2>{children}</section>,
 Field: ({ label, value, onChangeText }: { label: string; value: string; onChangeText: (v: string) => void }) => <label>{label}<input value={value} onChange={e => onChangeText(e.target.value)} /></label>,
 Chips: ({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { id: string; label: string }[] }) => <select value={value} onChange={e => onChange(e.target.value)}>{options.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}</select>,
}))
vi.mock('@/native/router', () => ({ router: { push: state.navigate } }))
vi.mock('@/features/auth/client', () => ({ authClient: { authorizedRequest: state.request } }))
import { EquipmentPanel } from '../../../mobile/src/features/workshop/EquipmentPanel'
const group = { id: 'g', name: 'Group A', projectNumber: 'P1', termId: 't', termName: 'Term', issuedAt: null, legacyRecords: false, status: 'NOT_ISSUED', members: [{ id: 's', name: 'Student', status: 'ACTIVE' }], items: ['Multimeter', 'Hot Glue Gun', 'Wire Cutter'].map(name => ({ name, status: 'NOT_ISSUED', returnedAt: null })) }
beforeEach(() => { state.arabic = false; state.request.mockReset(); state.request.mockImplementation(async (path: string) => path.endsWith('request-id') ? { id: 'request' } : path === '/workshop-equipment' ? [group] : {}) })
afterEach(cleanup)
it('manager confirms fixed kit handover', async () => { render(<EquipmentPanel manager />); await screen.findByText('P1 · Group A'); fireEvent.click(screen.getByRole('button', { name: 'Hand Over Equipment' })); expect(screen.getByText('Confirm handover of the three items?')).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Confirm' })); await waitFor(() => expect(state.request).toHaveBeenCalledWith('/workshop-equipment/g/handover', 'POST', { requestId: 'request' })) })
it('student sees read-only progress', async () => { render(<EquipmentPanel />); await screen.findByText('P1 · Group A'); expect(screen.getByText(/0\/3/)).toBeTruthy(); expect(screen.queryByRole('button', { name: 'Hand Over Equipment' })).toBeNull() })
it('manager submits selected returns', async () => { state.request.mockImplementation(async (path: string) => path.endsWith('request-id') ? { id: 'request' } : path === '/workshop-equipment' ? [{ ...group, status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }] : {}); render(<EquipmentPanel manager />); await screen.findByText('P1 · Group A'); fireEvent.click(screen.getAllByRole('button', { name: 'Select' })[0]); fireEvent.click(screen.getByRole('button', { name: 'Record return' })); fireEvent.click(screen.getByRole('button', { name: 'Confirm' })); await waitFor(() => expect(state.request).toHaveBeenCalledWith('/workshop-equipment/g/returns', 'POST', { requestId: 'request', items: ['Multimeter'] })) })


it('opens a reviewed reminder draft without sending a message', async () => {
  state.request.mockImplementation(async (path: string) => path === '/messages/equipment-reminder' ? { id: 'chat', outstanding: ['Wire Cutter'] } : path === '/workshop-equipment' ? [{ ...group, status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }] : {})
  render(<EquipmentPanel manager />); await screen.findByText(/Group A/);
  const selectors = screen.getAllByRole('combobox'); fireEvent.change(selectors[selectors.length - 1], { target: { value: 's' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send Reminder' }));
  await waitFor(() => expect(state.request).toHaveBeenCalledWith('/messages/equipment-reminder', 'POST', { projectId: 'g', studentId: 's' }))
  expect(state.navigate.mock.calls[0][0].params.draft).toContain('Wire Cutter')
  expect(state.request.mock.calls.some(call => call[0] === '/messages/chat')).toBe(false)
})
it('filters by semester and status and cancels a handover', async () => {
  state.request.mockImplementation(async (path: string) => path === '/workshop-equipment' ? [group, { ...group, id: 'old', name: 'Old', projectNumber: 'P2', termId: 'old', termName: 'Previous', status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }] : {})
  render(<EquipmentPanel manager />); await screen.findByText(/Group A/)
  const [semester, status] = screen.getAllByRole('combobox')
  fireEvent.change(semester, { target: { value: 'old' } }); expect(screen.queryByText(/Group A/)).toBeNull(); expect(screen.getByText(/Old/)).toBeTruthy()
  fireEvent.change(status, { target: { value: 'FULLY_RETURNED' } }); expect(screen.getByText('No groups found.')).toBeTruthy()
  fireEvent.change(semester, { target: { value: 'all' } }); fireEvent.change(status, { target: { value: 'NOT_ISSUED' } })
  fireEvent.click(screen.getByRole('button', { name: 'Hand Over Equipment' })); fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByText('Confirm handover of the three items?')).toBeNull()
  expect(state.request.mock.calls.some(call => call[1] === 'POST')).toBe(false)
})
it('retries a failed equipment load and reports failed reminders', async () => {
  let loads = 0
  state.request.mockImplementation(async (path: string) => path === '/workshop-equipment' ? (++loads === 1 ? Promise.reject(new Error('offline')) : [{ ...group, status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }]) : Promise.reject(new Error('offline')))
  render(<EquipmentPanel manager />); await screen.findByText('Could not complete the request.'); fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await screen.findByText(/Group A/)
  const selectors = screen.getAllByRole('combobox'); fireEvent.change(selectors[selectors.length - 1], { target: { value: 's' } }); fireEvent.click(screen.getByRole('button', { name: 'Send Reminder' }))
  expect(await screen.findByText('Could not complete the request.')).toBeTruthy()
})
it('prevents issuing kits with legacy records and shows completed historical returns', async () => {
  state.request.mockImplementation(async () => [
    { ...group, legacyRecords: true },
    { ...group, id: 'old', name: 'Old', projectNumber: 'P2', status: 'FULLY_RETURNED', issuedAt: '2026-01-01', items: group.items.map(i => ({ ...i, status: 'RETURNED', returnedAt: '2026-01-02' })) },
  ])
  render(<EquipmentPanel manager />); await screen.findByText(/Group A/)
  expect(screen.getByText('Legacy equipment records require review.')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Hand Over Equipment' }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText(/3\/3/)).toBeTruthy(); expect(screen.getByText(/Handed over/)).toBeTruthy()
})
it('deselects return items and reports failed return saves', async () => {
  state.request.mockImplementation(async (path: string) => path === '/workshop-equipment' ? [{ ...group, status: 'ISSUED', items: group.items.map(i => ({ ...i, status: 'NOT_RETURNED' })) }] : path.endsWith('request-id') ? { id: 'request' } : Promise.reject(new Error('offline')))
  render(<EquipmentPanel manager />); await screen.findByText(/Group A/)
  fireEvent.click(screen.getAllByRole('button', { name: 'Select' })[0]); fireEvent.click(screen.getByRole('button', { name: 'Selected' }))
  expect((screen.getByRole('button', { name: 'Record return' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getAllByRole('button', { name: 'Select' })[0]); fireEvent.click(screen.getByRole('button', { name: 'Record return' })); fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  expect(await screen.findByText('Could not complete the request.')).toBeTruthy()
})
it('shows translated labels and handles a group without a project number', async () => {
  state.arabic = true
  state.request.mockResolvedValue([{ ...group, projectNumber: null, status: 'UNKNOWN', members: [], items: [] }])
  render(<EquipmentPanel manager />)
  expect(await screen.findByText(/Group A/)).toBeTruthy()
  expect(screen.getByText(/UNKNOWN/)).toBeTruthy()
  expect(screen.getByText('المعدات والإرجاع')).toBeTruthy()
})
