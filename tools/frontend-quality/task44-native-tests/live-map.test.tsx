import React, { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => {
  Object.assign(globalThis, { require: () => 1 })
  return { request: vi.fn() }
})
vi.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) }))
vi.mock('react-native', () => {
  const View = ({ children }: { children: React.ReactNode }) => <div>{children}</div>
  return { View, ScrollView: View, AppState: { addEventListener: () => ({ remove() {} }) }, useWindowDimensions: () => ({ width: 390 }), StyleSheet: { create: (s: unknown) => s } }
})
vi.mock('react-native-svg', () => {
  const View = ({ children }: { children: React.ReactNode }) => <div>{children}</div>
  const G = ({ children, onPress, accessibilityLabel }: { children: React.ReactNode; onPress: () => void; accessibilityLabel: string }) => <button aria-label={accessibilityLabel} onClick={onPress}>{children}</button>
  return { default: View, G, Circle: () => null, Image: () => null, Rect: () => null, Text: View }
})
vi.mock('@/components', () => ({ AppText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => <button disabled={disabled} onClick={onPress}>{title}</button> }))
vi.mock('@/components/MobileKit', () => ({
  useCopy: () => (en: string) => en,
  Panel: ({ title, children }: { title: string; children: React.ReactNode }) => <section><h2>{title}</h2>{children}</section>,
  SearchField: ({ onChangeText }: { onChangeText: (s: string) => void }) => <input aria-label="Search groups" onChange={event => onChangeText(event.target.value)} />,
  Chips: ({ options, onChange }: { options: { id: string; label: string }[]; onChange: (s: string) => void }) => <div>{options.map(item => <button key={item.id} onClick={() => onChange(item.id)}>{item.label}</button>)}</div>,
}))
vi.mock('@/features/auth/client', () => ({ authClient: { authorizedRequest: state.request } }))
import { LiveWorkshopMap } from '../../../mobile/src/features/workshop/LiveWorkshopMap'

const group = { projectId: 'p1', name: 'Irrigation', projectNumber: 'G01', revision: 0, highlighted: true, members: [{ id: 's1', name: 'Sara' }] }
const table = { id: 'T1', shape: 'RECT', capacity: 2, geometry: { cx: 500, cy: 400, w: 140, h: 70 }, assignments: [group] }
let host: HTMLDivElement
let root: Root
async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
async function click(text: string) {
  const button = [...host.querySelectorAll('button')].find(item => item.textContent === text || item.getAttribute('aria-label') === text)
  if (!button) throw new Error(`Missing button ${text}`)
  await act(async () => button.click()); await flush()
}
describe('mobile workshop map', () => {
  beforeEach(() => {
    vi.clearAllMocks(); Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (fn: () => void) => fn() })
    state.request.mockImplementation(async (path: string) => {
      if (path === '/workshop-tables') return [table]
      if (path === '/workshop-tables/terms') return [{ id: 'term', name: 'Current term', isCurrent: true, eligibleGroupCount: 1 }]
      if (path.startsWith('/workshop-tables/projects')) return [{ id: 'p1', name: 'Irrigation', projectNumber: 'G01', tableId: 'T1', revision: 0 }]
      return {}
    })
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  })
  afterEach(async () => { await act(async () => root.unmount()); host.remove() })
  it('shows an assigned group to a student without management controls', async () => {
    await act(async () => root.render(<LiveWorkshopMap role="student" />)); await flush()
    await click('G01')
    expect(host.textContent).toContain('Sara')
    expect(host.textContent).not.toContain('Add rectangular table')
  })
  it('creates a table with selected capacity and shows a no-space failure', async () => {
    await act(async () => root.render(<LiveWorkshopMap role="workshop" />)); await flush()
    await click('2')
    await click('Add circular table')
    expect(state.request).toHaveBeenCalledWith('/workshop-tables', 'POST', { shape: 'ROUND', capacity: 2 })
    state.request.mockImplementationOnce(async () => { throw { status: 409 } })
    await click('Add rectangular table')
    expect(host.textContent).toContain('No available space in the workshop.')
  })
  it('uses group revisions for swap and release and prevents deleting an occupied table', async () => {
    state.request.mockImplementation(async (path: string) => {
      if (path === '/workshop-tables') return [table]
      if (path === '/workshop-tables/terms') return [{ id: 'term', name: 'Current term', isCurrent: true, eligibleGroupCount: 2 }]
      if (path.startsWith('/workshop-tables/projects')) return [
        { id: 'p1', name: 'Irrigation', projectNumber: 'G01', tableId: 'T1', revision: 0 },
        { id: 'p2', name: 'Other', projectNumber: 'G02', tableId: 'T2', revision: 4 },
      ]
      return {}
    })
    await act(async () => root.render(<LiveWorkshopMap role="workshop" />)); await flush()
    await click('G01')
    const groupButtons = [...host.querySelectorAll('button')].filter(item => item.textContent === 'G01')
    await act(async () => groupButtons[1].click()); await flush()
    const swapButtons = [...host.querySelectorAll('button')].filter(item => item.textContent === 'G02')
    await act(async () => swapButtons.at(-1)!.click()); await flush()
    await click('Swap tables')
    expect(state.request).toHaveBeenCalledWith('/workshop-tables/swap', 'POST', { firstProjectId: 'p1', secondProjectId: 'p2', firstRevision: 0, secondRevision: 4 })
    await click('Release')
    expect(state.request).toHaveBeenCalledWith('/workshop-tables/release', 'POST', { projectId: 'p1', expectedRevision: 0 })
    expect([...host.querySelectorAll('button')].find(item => item.textContent === 'Delete empty table')?.disabled).toBe(true)
  })
  it('shows equipment obligations before confirming term clearance', async () => {
    state.request.mockImplementation(async (path: string, method?: string) => {
      if (path === '/workshop-tables' && !method) return [table]
      if (path === '/workshop-tables/terms') return [{ id: 'term', name: 'Current term', isCurrent: true, eligibleGroupCount: 1 }]
      if (path.startsWith('/workshop-tables/projects')) return []
      if (path.startsWith('/workshop-tables/clearance')) return [{ id: 'p1', name: 'Irrigation', tableId: 'T1', revision: 3, outstanding: 2, damaged: 1, missing: 0 }]
      return {}
    })
    await act(async () => root.render(<LiveWorkshopMap role="workshop" />)); await flush()
    await click('Release all tables')
    expect(host.textContent).toContain('Outstanding 2')
    await click('Confirm release')
    expect(state.request).toHaveBeenCalledWith('/workshop-tables/release-all', 'POST', { termId: 'term', assignments: [{ projectId: 'p1', expectedRevision: 3 }] })
  })
  it('assigns a group, changes capacity, and deletes an empty table', async () => {
    state.request.mockImplementation(async (path: string, method?: string) => {
      if (path === '/workshop-tables' && !method) return [{ ...table, assignments: [] }]
      if (path === '/workshop-tables/terms') return [{ id: 'term', name: 'Current term', isCurrent: true, eligibleGroupCount: 1 }]
      if (path.startsWith('/workshop-tables/projects')) return [{ id: 'p1', name: 'Irrigation', projectNumber: 'G01', tableId: null, revision: -1 }]
      return {}
    })
    await act(async () => root.render(<LiveWorkshopMap role="workshop" />)); await flush()
    await click('Workshop table')
    expect(host.textContent).toContain('Available')
    await click('G01'); await click('Assign or reassign')
    expect(state.request).toHaveBeenCalledWith('/workshop-tables/assign', 'POST', { projectId: 'p1', tableId: 'T1', expectedRevision: -1 })
    const capacity = [...host.querySelectorAll('button')].filter(item => item.textContent === '2').at(-1)!
    await act(async () => capacity.click()); await flush()
    expect(state.request).toHaveBeenCalledWith('/workshop-tables/T1/capacity', 'PATCH', { capacity: 2 })
    await click('Delete empty table')
    expect(state.request).toHaveBeenCalledWith('/workshop-tables/T1', 'DELETE', undefined)
  })
  it('keeps redacted supervisor details private and handles empty eligibility', async () => {
    state.request.mockImplementation(async (path: string) => {
      if (path === '/workshop-tables') return [{ ...table, assignments: [{ ...group, projectId: null, name: null, projectNumber: null, highlighted: false, members: [] }] }]
      if (path === '/workshop-tables/terms') return [{ id: 'term', name: 'Current term', isCurrent: true, eligibleGroupCount: 0 }]
      if (path.startsWith('/workshop-tables/projects')) return []
      return {}
    })
    await act(async () => root.render(<LiveWorkshopMap role="supervisor" />)); await flush()
    await click('Workshop table')
    expect(host.textContent).toContain('Group details are not available.')
    expect(host.textContent).not.toContain('Sara')
    await act(async () => root.render(<LiveWorkshopMap role="workshop" />)); await flush()
    await click('Workshop table')
    expect(host.textContent).toContain('No eligible groups for this term.')
  })
  it('recovers from a network failure and filters the map', async () => {
    state.request.mockRejectedValueOnce(new Error('offline'))
    await act(async () => root.render(<LiveWorkshopMap role="student" />)); await flush()
    expect(host.textContent).toContain('Could not load or update the map.')
    await click('Retry')
    expect(host.textContent).not.toContain('Could not load or update the map.')
    await click('Assigned')
    const search = host.querySelector('input')!
    await act(async () => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; setter.call(search, 'Irrigation'); search.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(host.querySelector('button[aria-label="G01"]')).toBeTruthy()
  })
  it('renders shared circular and portrait tables, and supports zoom and filters', async () => {
    const second = { ...group, projectId: 'p2', name: 'Team Two', projectNumber: null, highlighted: false }
    state.request.mockResolvedValue([
      { ...table, shape: 'ROUND', assignments: [group, second] },
      { ...table, id: 'T2', geometry: { ...table.geometry, w: 70, h: 140 }, assignments: [] },
    ])
    await act(async () => root.render(<LiveWorkshopMap role="student" />)); await flush()
    expect(host.querySelector('button[aria-label="G01 · Team Two"]')).toBeTruthy()
    await click('Shared'); await click('−'); await click('+')
    await click('G01 · Team Two')
    expect(host.textContent).toContain('Team Two')
  })
  it('handles failed clearance requests and cancels confirmation', async () => {
    state.request.mockImplementation(async (path: string) => {
      if (path === '/workshop-tables') return [table]
      if (path === '/workshop-tables/terms') return [{ id: 'term', name: 'Current term', isCurrent: true, eligibleGroupCount: 1 }]
      if (path.startsWith('/workshop-tables/projects')) return []
      if (path.startsWith('/workshop-tables/clearance')) throw new Error('offline')
      return {}
    })
    await act(async () => root.render(<LiveWorkshopMap role="workshop" />)); await flush()
    await click('Release all tables')
    expect(host.textContent).toContain('Could not load or update the map.')
    state.request.mockImplementation(async (path: string) => {
      if (path.startsWith('/workshop-tables/clearance')) return []
      if (path === '/workshop-tables') return [table]
      if (path === '/workshop-tables/terms') return [{ id: 'term', name: 'Current term', isCurrent: true, eligibleGroupCount: 1 }]
      return []
    })
    await click('Release all tables'); await click('Cancel')
    expect(host.textContent).not.toContain('Confirm release')
  })
})
