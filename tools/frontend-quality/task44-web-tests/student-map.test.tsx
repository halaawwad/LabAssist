// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../../../shared/auth/web-session', () => ({ webClient: () => ({ authorizedRequest: state.request }) }))
import { StudentWorkshopMap } from '../../../frontend/student/src/components/StudentWorkshopMap'
import { WorkshopMapViewer } from '../../../shared/web/WorkshopMapViewer'

const assignment = { projectId: 'p1', name: 'Irrigation', projectNumber: 'G01', termId: 't1', revision: 0, highlighted: true, members: [{ id: 's1', name: 'Sara' }] }
const table = { id: 'table', shape: 'RECT', capacity: 2, geometry: { cx: 500, cy: 400, w: 140, h: 70 }, assignments: [assignment] }
let host: HTMLDivElement
let root: Root
async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
describe('student full workshop map', () => {
  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks()
    state.request.mockResolvedValue([table]); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
    await act(async () => root.render(<StudentWorkshopMap />))
  })
  afterEach(async () => { await act(async () => root.unmount()); host.remove() })
  it('opens the full highlighted current map and refreshes on focus', async () => {
    await act(async () => window.dispatchEvent(new Event('labassist:workshop-map'))); await flush()
    expect(host.querySelector('.is-highlighted')).toBeTruthy()
    const button = host.querySelector('button[aria-label="Irrigation"]') as HTMLButtonElement
    await act(async () => button.click()); await flush()
    expect(host.textContent).toContain('Sara')
    state.request.mockResolvedValue([{ ...table, assignments: [{ ...assignment, projectNumber: 'G02' }] }])
    await act(async () => window.dispatchEvent(new Event('focus'))); await flush()
    expect(host.textContent).toContain('G02')
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })
  it('allows retry when loading fails', async () => {
    state.request.mockRejectedValueOnce(new Error('offline'))
    await act(async () => window.dispatchEvent(new Event('labassist:workshop-map'))); await flush()
    expect(host.textContent).toContain('Could not load the map.')
    const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry')!
    await act(async () => retry.click()); await flush()
    expect(host.querySelector('.is-highlighted')).toBeTruthy()
  })
  it('shows an empty table in Arabic and closes from the backdrop', async () => {
    const closed = vi.fn()
    state.request.mockResolvedValue([{ ...table, assignments: [] }])
    await act(async () => root.render(<WorkshopMapViewer env={{} as never} onClose={closed} ar />)); await flush()
    expect(host.querySelector('[role="dialog"]')?.getAttribute('dir')).toBe('rtl')
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Workshop table"]')!.click()); await flush()
    expect(host.querySelector('.workshop-viewer-details')).toBeTruthy()
    await act(async () => host.querySelector('.workshop-viewer-backdrop')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(closed).toHaveBeenCalledOnce()
  })
  it('does not reveal redacted assignments and closes from its control', async () => {
    const closed = vi.fn()
    state.request.mockResolvedValue([{ ...table, assignments: [{ ...assignment, projectId: null, name: null, members: [] }] }])
    await act(async () => root.render(<WorkshopMapViewer env={{} as never} onClose={closed} />)); await flush()
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Workshop table"]')!.click()); await flush()
    expect(host.textContent).not.toContain('Sara')
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click())
    expect(closed).toHaveBeenCalledOnce()
  })
  it('renders a group-name fallback and keeps the dialog open when clicking inside', async () => {
    const closed = vi.fn()
    state.request.mockResolvedValue([{ ...table, assignments: [{ ...assignment, projectNumber: null }] }])
    await act(async () => root.render(<WorkshopMapViewer env={{} as never} onClose={closed} ar />)); await flush()
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Irrigation"]')!.click()); await flush()
    expect(host.querySelector('.workshop-viewer-details')?.textContent).toContain('Irrigation')
    await act(async () => host.querySelector('[role="dialog"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(closed).not.toHaveBeenCalled()
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })))
    expect(closed).not.toHaveBeenCalled()
  })
  it('shows Arabic retry and loading states without leaking a previous map', async () => {
    const closed=vi.fn();state.request.mockRejectedValueOnce(Error('offline'));
    await act(async()=>root.render(<WorkshopMapViewer env={{} as never} onClose={closed} ar />));await flush();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('تعذر تحميل الخريطة');
    await act(async()=>host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());await flush();
    expect(host.querySelector('.is-highlighted')).toBeTruthy();
    await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="إغلاق"]')!.click());expect(closed).toHaveBeenCalledOnce();
  })

})
