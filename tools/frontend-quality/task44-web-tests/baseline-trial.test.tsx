// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { baselinePlan } from '../../../backend/api/src/workshop-tables/baseline-plan'
import { workshopTables, capacityOf } from '../../../frontend/workshop/src/data/workshopTables'
const api = vi.hoisted(() => ({ baselineSandbox: vi.fn() }))
const locale = vi.hoisted(() => ({ language: 'en' }))
vi.mock('../../../frontend/workshop/src/api/workshopTables', () => ({ workshopTablesApi: api }))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext', () => ({ useI18n: () => locale }))
import { BaselinePlanningTrial } from '../../../frontend/workshop/src/components/BaselinePlanningTrial'
const inventory = workshopTables.map(t => ({ id: t.code, shape: t.shape === 'rect' ? 'RECT' as const : 'ROUND' as const, capacity: capacityOf(t.shape), geometry: { cx: t.cx, cy: t.cy, w: t.w, h: t.h } }))
let root: Root, host: HTMLDivElement
async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
async function run() { await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await flush() }
async function click(text: string) { const button = [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!; await act(async () => button.click()); await flush() }
async function change(label: string, value: string) {
  const input = [...host.querySelectorAll<HTMLInputElement>('input')].find(i => i.getAttribute('aria-label') === label)!
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })) }); await flush()
}
describe('baseline trial with per-group footprints', () => {
  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); locale.language = 'en'; vi.resetAllMocks()
    api.baselineSandbox.mockImplementation(async o => baselinePlan(inventory, o))
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
    await act(async () => root.render(<BaselinePlanningTrial />)); await flush()
  })
  afterEach(async () => { await act(async () => root.unmount()); host.remove() })
  it('shows all 30 group IDs while rendering metric benches and intact joined blocks in the full room', async () => {
    await run()
    const labels = [...host.querySelectorAll('.baseline-plan-map .live-group-labels > span')].map(s => s.textContent)
    expect(labels).toHaveLength(30); expect(new Set(labels).size).toBe(30); expect(labels).toContain('G30')
    expect(host.textContent).toContain('Requested groups: 30 · Placed: 30 · Without a place: 0')
    const original = inventory.find(t => t.id === 'R10')!
    const button = host.querySelector<HTMLButtonElement>('[data-table-id=R10]')!
    expect(parseFloat(button.style.left)).toBeCloseTo((original.geometry.cx + 731 * (1750 / 1496 - 1) - original.geometry.w / 2) / 1750 * 100)
    const bench = host.querySelector<HTMLButtonElement>('[data-table-id=R11]')!
    expect(parseFloat(bench.style.width)).toBeCloseTo(2 / 25 * 100)
    expect(parseFloat(bench.style.height)).toBeCloseTo(1 / 15 * 100)
    expect(host.querySelector('.live-workshop-floor')?.getAttribute('style')).toContain('1750 / 1050')
    await act(async () => button.click()); expect(host.querySelector('.baseline-selection')?.textContent).toContain('R10')
    expect(api.baselineSandbox.mock.calls[0][0].projects.map((p: { width: number }) => p.width).filter((w: number, i: number, a: number[]) => a.indexOf(w) === i).length).toBe(3)
  })
  it('edits only G30 dimensions and visibly lists that exact group when it cannot be placed', async () => {
    await change('G30 length', '3'); await change('G30 width', '2'); await run()
    expect(host.querySelector('.metric-limit')?.textContent).toContain('G30')
    expect(host.querySelector('.metric-limit')?.textContent).toContain('No checked space or compatible table')
    const projects = api.baselineSandbox.mock.calls[0][0].projects
    expect(projects[29]).toMatchObject({ number: 30, width: 3, depth: 2, basis: 'USER' })
    expect(projects[0]).toMatchObject({ number: 1, width: 0.4, depth: 0.3, basis: 'DEMO' })
  })
  it('keeps unknown sizes provisional instead of marking them verified', async () => {
    await click('Sizes are unknown'); await run()
    expect(host.textContent).toContain('Provisional placements with missing project size: 30')
    expect(host.querySelector('.status-pending')).not.toBeNull()
    await change('Number of groups', '45'); await run()
    expect(host.querySelector('.metric-limit')?.textContent).toContain('Project dimensions are required.')
    await click('Generate varied trial sizes'); expect(host.querySelector('[aria-live=polite]')).toBeNull()
  })
  it('supports independent floor projects and shows their linked area without moving benches', async () => {
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="G01 location"]')!
    await act(async () => { select.value = 'FLOOR'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    await change('G01 length', '2'); await change('G01 width', '1'); await run()
    expect(host.querySelector('.live-floor-projects')).not.toBeNull()
    expect(host.querySelectorAll('.floor-table-code')).toHaveLength(28)
  })
  it('supports trial failure, retry, smaller proposals and zero groups', async () => {
    api.baselineSandbox.mockRejectedValueOnce(new Error('offline')); await run(); expect(host.textContent).toContain('Could not calculate')
    await act(async () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click()); await run(); expect(api.baselineSandbox.mock.calls[1][0].allowSmaller).toBe(false)
    await change('Number of groups', '0'); await run(); expect(host.textContent).toContain('Requested groups: 0 · Placed: 0')
  })
  it('shows Arabic project rows and numbered assignments', async () => {
    locale.language = 'ar'; await act(async () => root.render(<BaselinePlanningTrial />)); await run()
    expect(host.textContent).toContain('المجموعات المطلوبة: 30 · موزعة: 30')
    expect(host.textContent).toContain('مثال تجريبي'); expect(host.textContent).toContain('قائمة كل مجموعة وطاولتها')
  })
  it('shows constrained baseline warnings, round-table selection and exact proposal sizes', async () => {
    const constrained = inventory.map(t => t.id === 'R1' ? { ...t, geometry: { ...t.geometry, cx: 1600 } } : t.id.match(/^R(1[89]|2[0-5])$/) ? { ...t, geometry: { ...t.geometry, cy: t.geometry.cy - 100 } } : t)
    api.baselineSandbox.mockImplementationOnce(async o => baselinePlan(constrained, o)); await run()
    expect(host.textContent).toContain('Some original furniture lies outside')
    expect(host.textContent).toContain('A requested aisle is wider')
    await act(async () => host.querySelector<HTMLButtonElement>('[data-table-id=C1]')!.click())
    expect(host.querySelector('.baseline-selection')?.textContent).toContain('Round table')
    await change('Number of groups', '40'); await run()
    expect(host.querySelector('.is-proposed-table')).not.toBeNull()
    expect(host.textContent).toMatch(/new table proposal|round-table replacement proposal/)
  })
  it.each(['resolve', 'reject'])('ignores a late %s after the trial view unmounts', async outcome => {
    let resolve!: (v: unknown) => void, reject!: (e: Error) => void
    api.baselineSandbox.mockReturnValueOnce(new Promise((yes, no) => { resolve = yes; reject = no })); await run()
    expect(host.textContent).toContain('Calculating…')
    await act(async () => root.render(<div>Closed view</div>))
    await act(async () => { if (outcome === 'resolve') resolve({}); else reject(new Error('late')) }); await flush()
    expect(host.textContent).toBe('Closed view')
  })
});
