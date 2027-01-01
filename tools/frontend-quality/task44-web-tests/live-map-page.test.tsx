// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  list: vi.fn(), terms: vi.fn(), projects: vi.fn(), create: vi.fn(), capacity: vi.fn(),
  assign: vi.fn(), swap: vi.fn(), release: vi.fn(), remove: vi.fn(), clearance: vi.fn(), releaseAll: vi.fn(), plan: vi.fn(), applyPlan: vi.fn(), sandbox: vi.fn(),
}))
const locale = vi.hoisted(() => ({ language: 'en' }))
vi.mock('../../../frontend/workshop/src/api/workshopTables', () => ({ workshopTablesApi: api }))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext', () => ({ useI18n: () => ({ language: locale.language, t: (key: string) => key }) }))
vi.mock('../../../frontend/workshop/src/components/PageHeader', () => ({ PageHeader: ({ search }: { search: { value: string; onChange: (value: string) => void } }) => <input aria-label="Search" value={search.value} onChange={event => search.onChange(event.target.value)} /> }))
vi.mock('lucide-react', () => ({ X: () => null }))
import { LiveWorkshopMapPage } from '../../../frontend/workshop/src/pages/LiveWorkshopMapPage'

const table = { id: 'table', shape: 'RECT', capacity: 2, geometry: { cx: 500, cy: 400, w: 140, h: 70 }, assignments: [] }
const group = { id: 'p1', name: 'Irrigation', projectNumber: 'G01', termId: 'term', tableId: null, revision: -1 }
const term = { id: 'term', name: 'Current term', isCurrent: true, eligibleGroupCount: 1 }
const proposal = { snapshot: 'hash', options: { termId: 'term', capacity: 2, spareGroups: 0 }, groupCount: 1, existingAssignments: 0,
  currentTableCount: 1, proposedTableCount: 1, currentCapacity: 2, proposedCapacity: 2, spareGroups: 1, spareShortfall: 0,
  assignments: [{ projectId: 'p1', name: 'Irrigation', tableId: 'table', expectedRevision: -1 }], additions: [], removals: [], unplaced: [],
  tables: [{ ...table, occupants: ['p1'] }] }
let host: HTMLDivElement
let root: Root
async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
async function click(text: string) {
  const button = [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === text)
  if (!button) throw new Error(`Button missing: ${text}`)
  await act(async () => button.click())
  await flush()
}
async function openLegacyTrial() { await click('Try a group count'); await click('Legacy drawing') }
async function select(label: string, value: string) {
  const element = [...document.querySelectorAll('label')].find(item => item.textContent?.startsWith(label))?.querySelector('select')
  if (!element) throw new Error(`Select missing: ${label}`)
  await act(async () => { element.value = value; element.dispatchEvent(new Event('change', { bubbles: true })) })
}

describe('workshop manager map interactions', () => {
  beforeEach(async () => {
    vi.clearAllMocks(); locale.language = 'en'
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    api.list.mockResolvedValue([table]); api.terms.mockResolvedValue([term]); api.projects.mockResolvedValue([group])
    for (const name of ['create','capacity','assign','swap','release','remove','releaseAll'] as const) api[name].mockResolvedValue({})
    api.clearance.mockResolvedValue([{ id: 'p1', name: 'Irrigation', tableId: 'table', revision: 1, outstanding: 2, damaged: 0, missing: 0 }])
    api.plan.mockResolvedValue(proposal); api.applyPlan.mockResolvedValue(proposal)
    api.sandbox.mockResolvedValue({ ...proposal, tables: [{ ...table, occupants: ['demo-001'] }] })
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
    await act(async () => root.render(<LiveWorkshopMapPage />)); await flush()
  })
  afterEach(async () => { await act(async () => root.unmount()); host.remove() })
  it('keeps the trial inline and preserves individual project inputs when collapsed and reopened', async () => {
    await click('Try a group count')
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(document.body.classList.contains('has-modal')).toBe(false)
    const input = document.querySelector<HTMLInputElement>('input[aria-label="G01 length"]')!
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '1.25'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    await click('Collapse trial')
    expect(document.querySelector('.workshop-planning-content')?.hasAttribute('hidden')).toBe(true)
    await click('Try a group count')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="G01 length"]')!.value).toBe('1.25')
    await click('Try a group count')
    expect(document.querySelector('.sandbox-toggle')?.getAttribute('aria-expanded')).toBe('false')
  })
  it('opens a count-only trial without modifying the semester or offering application', async () => {
    await openLegacyTrial()
    expect(api.sandbox).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Actual groups and bookings are ignored')
    expect(document.querySelector('.workshop-planning-content')!.textContent).not.toContain('Approve and apply distribution')
    await click('Preview trial')
    expect(api.sandbox).toHaveBeenCalledWith({ groupCount: 20, capacity: 2, spareGroups: 0, layout: 'CURRENT' })
    expect(document.querySelector('.workshop-planning-content')!.textContent).toContain('#1')
    expect(api.applyPlan).not.toHaveBeenCalled()
    await click('Collapse trial')
    expect(document.querySelector('.workshop-planning-content')?.hasAttribute('hidden')).toBe(true)
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(document.body.classList.contains('has-modal')).toBe(false)
  })
  it('uses trial controls and clears stale results when the count or options change', async () => {
    await openLegacyTrial(); await click('Preview trial')
    const dialog = document.querySelector('.workshop-planning-content')!
    const count = dialog.querySelector<HTMLInputElement>('input[type=number]')!
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(count, '250'); count.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(dialog.querySelector('[aria-live=polite]')).toBeNull()
    await select('Layout for trial', 'NEW'); await select('Groups per new table', '1')
    const spare = dialog.querySelectorAll<HTMLInputElement>('input[type=number]')[1]
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(spare, '3'); spare.dispatchEvent(new Event('input', { bubbles: true })) })
    await click('Preview trial')
    expect(api.sandbox).toHaveBeenLastCalledWith({ groupCount: 200, capacity: 1, spareGroups: 3, layout: 'NEW' })
  })
  it('reports trial shortage and retrieval failure without applying anything', async () => {
    api.sandbox.mockRejectedValueOnce(new Error('offline'))
    await openLegacyTrial(); await click('Preview trial')
    expect(document.body.textContent).toContain('Could not calculate the trial.')
    api.sandbox.mockResolvedValueOnce({ ...proposal, unplaced: ['demo-001'], spareShortfall: 2, tables: [] })
    await click('Preview trial')
    expect(document.body.textContent).toContain('Map space is insufficient. Unplaced groups: 1')
    expect(document.body.textContent).toContain('Unavailable spare places: 2')
    expect(api.applyPlan).not.toHaveBeenCalled()
  })
  it.each(['resolve', 'reject'])('ignores a late trial %s after closing', async outcome => {
    let resolve!: (value: unknown) => void, reject!: (error: Error) => void
    api.sandbox.mockReturnValueOnce(new Promise((yes, no) => { resolve = yes; reject = no }))
    await openLegacyTrial(); await click('Preview trial')
    expect(document.querySelector('.workshop-planning-content')!.textContent).toContain('Calculating…')
    await click('Collapse trial')
    await act(async () => { if (outcome === 'resolve') resolve(proposal); else reject(new Error('late')) }); await flush()
    await openLegacyTrial()
    expect(document.querySelector('.workshop-planning-content [aria-live=polite]')).toBeNull()
    expect(document.querySelector('.workshop-planning-content [role=alert]')).toBeNull()
  })
  it('presents the count-only trial in Arabic', async () => {
    locale.language = 'ar'; await act(async () => root.render(<LiveWorkshopMapPage />))
    await click('تجربة عدد المجموعات'); await click('الرسم السابق'); await click('معاينة التجربة')
    expect(document.body.textContent).toContain('توزيع تجريبي — بدون حفظ')
    expect(document.body.textContent).toContain('المجموعات: 1')
  })
  it('previews distribution without applying and requires explicit approval', async () => {
    await click('Suggest semester distribution')
    expect(api.plan).toHaveBeenCalledWith('term', 1, 0)
    expect(api.applyPlan).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Already assigned: 0')
    expect(document.querySelector('.semester-plan-map')).toBeTruthy()
    const mapButton = document.querySelector<HTMLButtonElement>('.semester-plan-map button')!
    await act(async () => mapButton.click())
    await click('Approve and apply distribution')
    expect(api.applyPlan).toHaveBeenCalledWith(proposal)
    expect(document.querySelector('[role=dialog]')).toBeNull()
  })
  it('dismisses a proposal without mutation', async () => {
    await click('Suggest semester distribution')
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(api.applyPlan).not.toHaveBeenCalled()
  })
  it('blocks insufficient map space and displays surplus and spare limitations', async () => {
    api.plan.mockResolvedValueOnce({ ...proposal, unplaced: ['p1'], removals: ['empty'], spareShortfall: 2, tables: [{ ...table, occupants: ['unknown'] }] })
    await click('Suggest semester distribution')
    expect(document.body.textContent).toContain('Unplaced groups: 1')
    expect(document.body.textContent).toContain('Empty tables to remove: empty')
    expect(document.body.textContent).toContain('Requested spare places not available: 2')
    const approve = [...document.querySelectorAll('button')].find(b => b.textContent === 'Approve and apply distribution')!
    expect(approve.disabled).toBe(true)
  })
  it('requires a fresh preview after failed application', async () => {
    api.applyPlan.mockRejectedValueOnce({status:409,detail:'Map or groups changed. Preview again.'})
    await click('Suggest semester distribution'); await click('Approve and apply distribution')
    expect(document.body.textContent).toContain('Close it and request a fresh suggestion')
    expect([...document.querySelectorAll('button')].find(b => b.textContent === 'Approve and apply distribution')!.disabled).toBe(false)
  })
  it('bounds spare places and reports preview failures', async () => {
    const input = host.querySelector<HTMLInputElement>('input[type=number]')!
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '20'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    api.plan.mockRejectedValueOnce(new Error('unavailable'))
    await click('Suggest semester distribution')
    expect(api.plan).toHaveBeenCalledWith('term', 1, 10)
    expect(host.textContent).toContain('Unable to complete the request.')
  })
  it('shows the semester proposal in Arabic', async () => {
    locale.language = 'ar'
    await act(async () => root.render(<LiveWorkshopMapPage />))
    await click('اقتراح توزيع الفصل')
    expect(document.body.textContent).toContain('معاينة توزيع الفصل')
    expect(document.body.textContent).toContain('لا يُطبّق شيء قبل موافقتك.')
    await click('موافقة وتطبيق التوزيع')
    expect(api.applyPlan).toHaveBeenCalledWith(proposal)
  })

  it('creates either shape with chosen capacity and reports no space', async () => {
    await select('Capacity', '2')
    await click('Add circular table')
    expect(api.create).toHaveBeenCalledWith('ROUND', 2)
    api.create.mockRejectedValueOnce({ status: 409 })
    await click('Add rectangular table')
    expect(host.textContent).toContain('No available space in the workshop.')
  })

  it('loads eligible groups and assigns their current revision', async () => {
    const map = host.querySelector('button[aria-label="Workshop table"]') as HTMLButtonElement
    await act(async () => map.click()); await flush()
    await select('Group', 'p1')
    await click('Assign or reassign')
    expect(api.assign).toHaveBeenCalledWith('p1', 'table', -1)
  })

  it('shows outstanding equipment before releasing the selected term', async () => {
    await click('Release all tables')
    expect(document.body.textContent).toContain('Outstanding: 2')
    const confirm = [...document.querySelectorAll('button')].find(item => item.textContent === 'Confirm release')!
    await act(async () => confirm.click()); await flush()
    expect(api.releaseAll).toHaveBeenCalledWith('term', [{ id: 'p1', name: 'Irrigation', tableId: 'table', revision: 1, outstanding: 2, damaged: 0, missing: 0 }])
  })

  it('updates capacity and deletes only an empty table', async () => {
    const map = host.querySelector('button[aria-label="Workshop table"]') as HTMLButtonElement
    await act(async () => map.click()); await flush()
    const selects = [...document.querySelectorAll('label')].filter(item => item.textContent?.startsWith('Capacity'))
    const control = selects[1].querySelector('select')!
    await act(async () => { control.value = '1'; control.dispatchEvent(new Event('change', { bubbles: true })) }); await flush()
    expect(api.capacity).toHaveBeenCalledWith('table', 1)
    await click('Delete empty table')
    expect(api.remove).toHaveBeenCalledWith('table')
  })

  it('swaps assigned groups and releases a group using their revisions', async () => {
    const assignment = { projectId: 'p1', name: 'Irrigation', projectNumber: 'G01', termId: 'term', revision: 3, members: [{ id: 's1', name: 'Sara' }] }
    api.list.mockResolvedValue([{ ...table, assignments: [assignment] }])
    api.projects.mockResolvedValue([{ ...group, tableId: 'table', revision: 3 }, { ...group, id: 'p2', name: 'Other', projectNumber: 'G02', tableId: 'another', revision: 4 }])
    await click('Add circular table')
    const map = host.querySelector('button[aria-label="Irrigation"]') as HTMLButtonElement
    await act(async () => map.click()); await flush()
    await select('Group', 'p1')
    await select('Swap with group', 'p2')
    await click('Swap tables')
    expect(api.swap).toHaveBeenCalledWith('p1', 'p2', 3, 4)
    await click('Release')
    expect(api.release).toHaveBeenCalledWith('p1', 3)
    const remove = [...document.querySelectorAll('button')].find(item => item.textContent === 'Delete empty table')!
    expect(remove.disabled).toBe(true)
  })

  it('retries a failed group query and supports map drag creation', async () => {
    api.create.mockRejectedValueOnce(new Error('offline'))
    await click('Add circular table')
    expect(host.textContent).toContain('Unable to complete the request.')
    await click('Retry')
    expect(host.textContent).not.toContain('Unable to complete the request.')
    const panel = host.querySelector('.map-panel')!
    await act(async () => {
      const event = new Event('drop', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: { getData: () => 'RECT' } })
      panel.dispatchEvent(event)
    }); await flush()
    expect(api.create).toHaveBeenLastCalledWith('RECT', 1)
  })
  it('filters by group names, applies status filters, and closes dialogs', async () => {
    const assigned = { ...table, assignments: [{ projectId: 'p1', name: 'Irrigation', projectNumber: 'G01', termId: 'term', revision: 0, members: [{ id: 's1', name: 'Sara' }] }] }
    api.list.mockResolvedValue([assigned, { ...table, id: 'empty' }])
    await click('Add circular table')
    const search = host.querySelector<HTMLInputElement>('input[aria-label="Search"]')!
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'Sara'); search.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(host.querySelector('.table-list')?.textContent).toContain('Irrigation')
    expect(host.querySelector('.table-list')?.textContent).not.toContain('Available')
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, ''); search.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => [...host.querySelectorAll('button')].find(item => item.textContent?.startsWith('mapPage.filters.free'))!.click()); await flush()
    expect(host.querySelector('.table-list')?.textContent).toContain('Available')
    const empty = [...host.querySelectorAll<HTMLButtonElement>('button[aria-label="Workshop table"]')][0]
    await act(async () => empty.click()); await flush()
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('.modal-panel')).toBeNull()
  })
  it('reports group-loading errors and responds to a term change', async () => {
    api.terms.mockResolvedValue([term, { ...term, id: 'other', name: 'Other term', isCurrent: false }])
    await click('Add circular table')
    api.projects.mockRejectedValueOnce(new Error('offline'))
    await select('Term', 'other'); await flush()
    expect(host.textContent).toContain('Unable to complete the request.')
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Workshop table"]')!.click()); await flush()
    expect(document.body.textContent).toContain('Could not load groups. Please retry.')
  })
  it('rejects invalid drag payloads and closes a clearance dialog', async () => {
    const panel = host.querySelector('.map-panel')!
    await act(async () => { const event = new Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(event, 'dataTransfer', { value: { getData: () => 'INVALID' } }); panel.dispatchEvent(event) })
    expect(api.create).not.toHaveBeenCalled()
    await click('Release all tables')
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.body.textContent).not.toContain('End-of-term clearance')
  })
  it('renders Arabic copy and warns when no groups are eligible', async () => {
    locale.language = 'ar'; api.projects.mockResolvedValue([])
    await act(async () => root.render(<LiveWorkshopMapPage />))
    const termSelect = host.querySelector<HTMLSelectElement>('select')!
    await act(async () => { termSelect.value = ''; termSelect.dispatchEvent(new Event('change', { bubbles: true })) }); await flush()
    await act(async () => { termSelect.value = 'term'; termSelect.dispatchEvent(new Event('change', { bubbles: true })) }); await flush()
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Workshop table"]')!.click()); await flush()
    expect(document.querySelector('.modal-panel select:disabled')).toBeTruthy()
  })
  it('handles current empty terms, past terms, and no terms without guessing groups', async () => {
    for (const terms of [[{ ...term, eligibleGroupCount: 0 }], [{ ...term, isCurrent: false }], []]) {
      await act(async () => root.unmount())
      api.terms.mockResolvedValue(terms); api.projects.mockResolvedValue([])
      root = createRoot(host)
      await act(async () => root.render(<LiveWorkshopMapPage />)); await flush()
      expect(host.querySelector('select')).toBeTruthy()
    }
  })
})
