import { beforeEach, describe, expect, it, vi } from 'vitest'

const { request } = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../../../shared/auth/web-session', () => ({ webClient: () => ({ authorizedRequest: request }) }))
import { workshopTablesApi } from '../src/api/workshopTables'

describe('workshop table requests', () => {
  beforeEach(() => request.mockReset())
  it('sends only a count and trial options, never a student roster', () => {
    const options = { groupCount: 12, capacity: 2, spareGroups: 0, layout: 'NEW' as const }
    workshopTablesApi.sandbox(options)
    expect(request).toHaveBeenCalledWith('/workshop-tables/plan/sandbox', 'POST', options)
  })
  it('keeps preview read-only and submits only server-validated approval parameters', () => {
    workshopTablesApi.plan('term', 2, 3)
    workshopTablesApi.applyPlan({ options: { termId: 'term', capacity: 2, spareGroups: 3 }, snapshot: 'hash', assignments: [{ projectId: 'do-not-trust' }] } as never)
    expect(request.mock.calls).toEqual([
      ['/workshop-tables/plan', 'POST', { termId: 'term', capacity: 2, spareGroups: 3 }],
      ['/workshop-tables/plan/apply', 'POST', { termId: 'term', capacity: 2, spareGroups: 3, snapshot: 'hash', approved: true }],
    ])
  })

  it('sends both revisions for an atomic swap', () => {
    workshopTablesApi.swap('first', 'second', 3, 8)
    expect(request).toHaveBeenCalledWith('/workshop-tables/swap', 'POST', {
      firstProjectId: 'first', secondProjectId: 'second', firstRevision: 3, secondRevision: 8,
    })
  })

  it('sends the displayed clearance revisions when releasing a term', () => {
    workshopTablesApi.releaseAll('term', [{ id: 'group', name: 'Group', tableId: 'R1', revision: 4, outstanding: 2, damaged: 1, missing: 0 }])
    expect(request).toHaveBeenCalledWith('/workshop-tables/release-all', 'POST', {
      termId: 'term', assignments: [{ projectId: 'group', expectedRevision: 4 }],
    })
  })

  it('selects capacity independently of table shape', () => {
    workshopTablesApi.create('RECT', 2)
    expect(request).toHaveBeenCalledWith('/workshop-tables', 'POST', { shape: 'RECT', capacity: 2 })
  })

  it('uses encoded term and table identifiers for reads and mutations', () => {
    workshopTablesApi.list()
    workshopTablesApi.terms()
    workshopTablesApi.projects('term /1')
    workshopTablesApi.clearance('term /1')
    workshopTablesApi.capacity('table /1', 2)
    workshopTablesApi.remove('table /1')
    expect(request.mock.calls).toEqual([
      ['/workshop-tables'], ['/workshop-tables/terms'],
      ['/workshop-tables/projects?termId=term%20%2F1'], ['/workshop-tables/clearance?termId=term%20%2F1'],
      ['/workshop-tables/table%20%2F1/capacity', 'PATCH', { capacity: 2 }],
      ['/workshop-tables/table%20%2F1', 'DELETE'],
    ])
  })

  it('sends the current revision for assignment and release', () => {
    workshopTablesApi.assign('group', 'table', 3)
    workshopTablesApi.release('group', 4)
    expect(request.mock.calls).toEqual([
      ['/workshop-tables/assign', 'POST', { projectId: 'group', tableId: 'table', expectedRevision: 3 }],
      ['/workshop-tables/release', 'POST', { projectId: 'group', expectedRevision: 4 }],
    ])
  })
})
