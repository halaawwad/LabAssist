import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { eligibleGroups, GroupSelector, groupIdentifier, TableGroups } from '../src/components/LiveTableDetails'
import type { LiveTable, TableProject } from '../src/api/workshopTables'
import { LiveWorkshopFloor } from '../src/components/LiveWorkshopFloor'

const empty: LiveTable = { id: 'R1', shape: 'RECT', capacity: 2, geometry: { cx: 1, cy: 1, w: 1, h: 1 }, assignments: [] }
const group = { projectId: 'p1', name: 'Irrigation', projectNumber: 'G01', termId: 'term', revision: 0, members: [{ id: 's1', name: 'Sara' }] }
const project: TableProject = { id: 'p1', name: 'Irrigation', projectNumber: 'G01', termId: 'term', tableId: null, revision: -1 }

describe('real workshop map group display', () => {
  it('renders no label for an empty table', () => {
    expect(renderToStaticMarkup(createElement(TableGroups, { table: empty }))).toBe('')
  })
  it('renders group identifiers and student names for shared tables', () => {
    const table = { ...empty, assignments: [group, { ...group, projectId: 'p2', projectNumber: 'G02', members: [{ id: 's2', name: 'Ahmad' }] }] }
    const html = renderToStaticMarkup(createElement(TableGroups, { table }))
    expect(html).toContain('G01')
    expect(html).toContain('G02')
    expect(html).toContain('Sara')
    expect(html).toContain('Ahmad')
    expect(html).not.toContain('R1')
  })
  it('shows eligible groups for the selected term and preserves current assignments at capacity', () => {
    const table = { ...empty, capacity: 1, assignments: [group] }
    const own = { ...project, tableId: 'R1' }
    expect(eligibleGroups([own, { ...project, id: 'p2' }, { ...project, id: 'p3', termId: 'other' }], table, 'term')).toEqual([own])
    const html = renderToStaticMarkup(createElement(GroupSelector, { groups: eligibleGroups([project], empty, 'term'), value: '', onChange: () => {}, loading: false, ar: false }))
    expect(html).toContain('G01')
    expect(html).toContain('Irrigation')
  })
  it('explains when no eligible group exists', () => {
    const html = renderToStaticMarkup(createElement(GroupSelector, { groups: [], value: '', onChange: () => {}, loading: false, ar: false }))
    expect(html).toContain('No eligible groups available for this term.')
  })
  it('uses names and members as fallbacks for missing group codes', () => {
    expect(groupIdentifier({ name: ' Project ', projectNumber: null })).toBe('Project')
    expect(groupIdentifier({ name: '', projectNumber: '', members: [{ name: 'Sara' }, { name: 'Ali' }] })).toBe('Sara, Ali')
    expect(groupIdentifier({ name: '', projectNumber: null })).toBe('Unnamed group')
  })
  it('distinguishes loading, failure and empty states in both languages', () => {
    const make = (loading: boolean, failed: boolean, ar: boolean) => renderToStaticMarkup(createElement(GroupSelector, { groups: [], value: '', onChange: () => {}, loading, failed, ar }))
    expect(make(true, false, false)).toContain('Loading groups')
    expect(make(false, true, false)).toContain('Could not load groups')
    expect(make(false, true, true)).toContain('role="alert"')
    expect(make(false, false, true)).toContain('disabled')
  })
  it('renders group names when no short code is present', () => {
    const table = { ...empty, assignments: [{ ...group, projectNumber: null }] }
    expect(renderToStaticMarkup(createElement(TableGroups, { table }))).toContain('Irrigation')
    expect(renderToStaticMarkup(createElement(GroupSelector, { groups: [{ ...project, projectNumber: null }], value: '', onChange: () => {}, loading: false, ar: false }))).toContain('Irrigation')
  })
  it('highlights authorized tables while omitting redacted supervisor details', () => {
    const hidden = { ...group, projectId: null, name: null, members: [] } as unknown as typeof group
    const table = { ...empty, assignments: [{ ...group, highlighted: true }, hidden] }
    const html = renderToStaticMarkup(createElement(LiveWorkshopFloor, { tables: [table], onSelect: () => {} }))
    expect(html).toContain('is-highlighted')
    expect(html).toContain('Sara')
    expect(html).not.toContain('Unnamed group')
  })
  it('renders shared circular and portrait tables with filtering and accessible names', () => {
    const round = { ...empty, shape: 'ROUND' as const, assignments: [group, { ...group, projectId: 'p2', name: 'Second' }] }
    const portrait = { ...empty, id: 'portrait', geometry: { cx: 10, cy: 10, w: 70, h: 140 } }
    const html = renderToStaticMarkup(createElement(LiveWorkshopFloor, { tables: [round, portrait], matches: () => false, onSelect: () => {} }))
    expect(html).toContain('is-round')
    expect(html).toContain('is-dimmed')
    expect(html).toContain('status-shared')
    expect(html).toContain('transform="translate(70 0) rotate(90)"')
    expect(html).toContain('Irrigation, Second')
  })
})
