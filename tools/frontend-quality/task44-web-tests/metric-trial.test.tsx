// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { metricPlan } from '../../../backend/api/src/workshop-tables/metric-capacity'
const api = vi.hoisted(() => ({ metricSandbox: vi.fn() }))
const locale = vi.hoisted(() => ({ language: 'en' }))
vi.mock('../../../frontend/workshop/src/api/workshopTables', () => ({ workshopTablesApi: api }))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext', () => ({ useI18n: () => locale }))
import { MetricPlanningTrial } from '../../../frontend/workshop/src/components/MetricPlanningTrial'
let host: HTMLDivElement, root: Root
const fixed = Array.from({ length: 25 }, (_, i) => `R${i}`)
async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
async function change(label: string, value: string) {
  const input = [...host.querySelectorAll<HTMLInputElement>('input')].find(i => i.getAttribute('aria-label') === label)!
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })) }); await flush()
}
async function run() { await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await flush() }
describe('physical planning trial', () => {
  beforeEach(async () => {
    locale.language = 'en'; vi.resetAllMocks(); Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    api.metricSandbox.mockImplementation(async options => metricPlan(options, fixed, ['C1', 'C2', 'C3']))
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
    await act(async () => root.render(<MetricPlanningTrial />))
  })
  afterEach(async () => { await act(async () => root.unmount()); host.remove() })
  it('uses 25x15m and preserves fixed dimensions while showing geometric capacity', async () => {
    await run(); expect(api.metricSandbox.mock.calls[0][0]).toMatchObject({ roomWidth: 25, roomDepth: 15, tableWidth: 2, tableDepth: 1 })
    expect(host.textContent).toContain('375 m²'); expect(host.textContent).toContain('Capacity of the proposed layout: 27')
    expect(host.querySelectorAll('[data-metric-station]')).toHaveLength(25)
    expect(host.textContent).toContain('Preserved fixed benches (2 × 1 m): 25')
    expect(host.querySelectorAll('.metric-floor .live-furniture-art')).toHaveLength(25)
    expect(host.querySelector('.metric-floor [data-table-seat]')).not.toBeNull()
    expect(host.querySelector('.metric-floor image[href*="workshop-table-rect"]')).not.toBeNull()
    expect(host.querySelector('[data-metric-clearances]')).toBeNull()
  })
  it('reveals clearances on demand without changing the calculation or furniture size', async () => {
    await run()
    const before = [...host.querySelectorAll('[data-metric-station]')].map(s => [s.getAttribute('data-table-length'), s.getAttribute('data-table-depth')])
    const controls = [...host.querySelectorAll('label')].find(l => l.textContent?.trim() === 'Show aisles and working clearances')!
    await act(async () => controls.querySelector<HTMLInputElement>('input')!.click())
    expect(host.querySelector('[data-metric-clearances]')).not.toBeNull()
    expect([...host.querySelectorAll('[data-metric-station]')].map(s => [s.getAttribute('data-table-length'), s.getAttribute('data-table-depth')])).toEqual(before)
    expect(api.metricSandbox).toHaveBeenCalledTimes(1)
  })
  it('reports 40 requested versus 27 places without cramming', async () => {
    await change('Number of groups', '40'); await run()
    expect(host.textContent).toContain('Does not fit: 40 requested'); expect(host.textContent).toContain('unplaced 13')
    expect(host.textContent).toContain('2 × 1 m'); expect(host.textContent).toContain('Round tables proposed for replacement: 2')
  })
  it('shows exact smaller sizes and recomputes when they are disabled', async () => {
    await change('Number of groups', '80'); await change('Project length (m)', '0.4'); await change('Project width (m)', '0.4'); await run()
    expect(host.textContent).toContain('0.8 × 0.6 m'); expect(host.textContent).toContain('Capacity of the proposed layout: 56')
    expect(host.querySelectorAll('[data-smaller-proposal]')).toHaveLength(3)
    await act(async () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
    expect(host.querySelector('[aria-live=polite]')).toBeNull()
    await run(); expect(host.textContent).toContain('Capacity of the proposed layout: 54')
  })
  it('explains insufficient floor space for retained furniture, spare places and large projects', async () => {
    await change('Room length (m)', '3'); await change('Room width (m)', '3'); await change('Spare group places', '2'); await run()
    expect(host.textContent).toContain('The fixed benches themselves do not fit')
    expect(host.textContent).toContain('Unavailable spare places: 2')
    await change('Room length (m)', '25'); await change('Room width (m)', '15'); await change('Project length (m)', '3'); await change('Project width (m)', '2'); await run()
    expect(host.textContent).toContain('The project is too large to share')
  })
  it('updates clearances, minimum proposals and per-table permission without altering fixed dimensions', async () => {
    await change('Minimum proposed small-table length (m)', '1'); await change('Minimum proposed small-table width (m)', '0.7')
    await change('Working clearance around each station (m)', '0.8'); await change('Main and cross aisle width (m)', '1.4')
    await change('Wall clearance (m)', '0.7'); await change('Reserved back-wall service strip (m)', '1.3')
    const select = host.querySelector('select')!
    await act(async () => { select.value = '1'; select.dispatchEvent(new Event('change', { bubbles: true })) }); await run()
    expect(api.metricSandbox.mock.calls[0][0]).toMatchObject({ capacity: 1, smallMinWidth: 1, smallMinDepth: 0.7, workClearance: 0.8, aisle: 1.4, wallMargin: 0.7, serviceDepth: 1.3, tableWidth: 2, tableDepth: 1 })
  })
  it('shows an API failure and successfully retries', async () => {
    api.metricSandbox.mockRejectedValueOnce(new Error('offline')); await run()
    expect(host.textContent).toContain('Could not calculate.'); await run()
    expect(host.textContent).not.toContain('Could not calculate.')
  })
  it('supports Arabic and zero groups with preserved empty benches', async () => {
    locale.language = 'ar'; await act(async () => root.render(<MetricPlanningTrial />))
    await change('عدد المجموعات', '0'); await run()
    expect(host.textContent).toContain('الطاولات الثابتة المحفوظة (2 × 1 م): 25')
    expect(host.textContent).toContain('يسع ضمن الافتراضات الهندسية المدخلة')
    expect(host.querySelectorAll('[data-metric-station]')).toHaveLength(25)
  })
  it.each(['resolve', 'reject'])('ignores late %s after leaving the metric view', async outcome => {
    let resolve!: (v: unknown) => void, reject!: (e: Error) => void
    api.metricSandbox.mockReturnValueOnce(new Promise((yes, no) => { resolve = yes; reject = no })); await run()
    expect(host.textContent).toContain('Calculating…')
    await act(async () => root.render(<div>Other view</div>))
    await act(async () => { if (outcome === 'resolve') resolve({}); else reject(new Error('late')) }); await flush()
    expect(host.textContent).toBe('Other view')
  })
})
