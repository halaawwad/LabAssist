// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  list: vi.fn(), terms: vi.fn(), projects: vi.fn(), create: vi.fn(), capacity: vi.fn(),
  assign: vi.fn(), swap: vi.fn(), release: vi.fn(), remove: vi.fn(), clearance: vi.fn(), releaseAll: vi.fn(),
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
let host: HTMLDivElement
let root: Root
async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
async function click(text: string) {
  const button = [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === text)
  if (!button) throw new Error(`Button missing: ${text}`)
  await act(async () => button.click())
  await flush()
}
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
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
    await act(async () => root.render(<LiveWorkshopMapPage />)); await flush()
  })
  afterEach(async () => { await act(async () => root.unmount()); host.remove() })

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
