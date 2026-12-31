import { webClient } from '../../../../shared/auth/web-session'

export type TableAssignment = {
  projectId: string
  name: string
  projectNumber: string | null
  termId: string
  revision: number
  highlighted?: boolean
  members: { id: string; name: string }[]
}
export type LiveTable = {
  id: string
  shape: 'RECT' | 'ROUND'
  capacity: number
  geometry: { cx: number; cy: number; w: number; h: number }
  assignments: TableAssignment[]
}
export type TableProject = { id: string; name: string; projectNumber: string | null; termId: string; tableId: string | null; revision: number; members?: { id: string; name: string }[] }
export type Clearance = { id: string; name: string; tableId: string; revision: number; outstanding: number; damaged: number; missing: number }
export type WorkshopTerm = { id: string; name: string; isCurrent: boolean; eligibleGroupCount: number }

export type SemesterPlan = {
  snapshot: string; options: { termId: string; capacity: number; spareGroups: number }
  groupCount: number; existingAssignments: number; currentTableCount: number; proposedTableCount: number
  currentCapacity: number; proposedCapacity: number; spareGroups: number; spareShortfall: number
  assignments: { projectId: string; name: string; tableId: string; expectedRevision: number }[]
  additions: { id: string }[]; removals: string[]; unplaced: string[]
  tables: (Omit<LiveTable, 'assignments'> & { occupants: string[] })[]
}
const client = () => webClient(import.meta.env)
export type MetricOptions = { groupCount: number; capacity: number; spareGroups: number; roomWidth: number; roomDepth: number; tableWidth: number; tableDepth: number; projectWidth: number; projectDepth: number; workClearance: number; aisle: number; wallMargin: number; serviceDepth: number; allowSmaller: boolean; smallMinWidth: number; smallMinDepth: number }
export type MetricPlan = { options: MetricOptions; roomArea: number; usableArea: number; reservedArea: number; maximumGroups: number; groupsPerTable: number; placedGroups: number; unplacedGroups: number; proposedTables: number; spareShortfall: number; currentTables: number; additionalTablesNeeded: number; newTables: number; replacedRoundTables: number; unusedRoundTables: number; fixedTableCount: number; fixedFurnitureFits: boolean; tableProposals: { width: number; depth: number; count: number; smaller: boolean }[]; workZone: { x: number; y: number; width: number; depth: number }; placements: { x: number; y: number; width: number; depth: number; groups: number[]; rotated: boolean; fixedId: string | null; smaller: boolean; tableWidth: number; tableDepth: number; table: { x: number; y: number; width: number; depth: number }; project: { x: number; y: number; width: number; depth: number } | null }[] }
const termQuery = (termId: string) => `?termId=${encodeURIComponent(termId)}`

export const workshopTablesApi = {
  metricSandbox: (options: MetricOptions) => client().authorizedRequest<MetricPlan>('/workshop-tables/plan/metric-sandbox', 'POST', options),
  sandbox: (options: { groupCount: number; capacity: number; spareGroups: number; layout: 'CURRENT' | 'NEW' }) => client().authorizedRequest<SemesterPlan>('/workshop-tables/plan/sandbox', 'POST', options),
  plan: (termId: string, capacity: number, spareGroups: number) => client().authorizedRequest<SemesterPlan>('/workshop-tables/plan', 'POST', { termId, capacity, spareGroups }),
  applyPlan: (plan: SemesterPlan) => client().authorizedRequest<SemesterPlan>('/workshop-tables/plan/apply', 'POST', { ...plan.options, snapshot: plan.snapshot, approved: true }),
  list: () => client().authorizedRequest<LiveTable[]>('/workshop-tables'),
  terms: () => client().authorizedRequest<WorkshopTerm[]>('/workshop-tables/terms'),
  projects: (termId: string) => client().authorizedRequest<TableProject[]>(`/workshop-tables/projects${termQuery(termId)}`),
  clearance: (termId: string) => client().authorizedRequest<Clearance[]>(`/workshop-tables/clearance${termQuery(termId)}`),
  create: (shape: LiveTable['shape'], capacity: number) => client().authorizedRequest<LiveTable>('/workshop-tables', 'POST', { shape, capacity }),
  capacity: (tableId: string, capacity: number) => client().authorizedRequest(`/workshop-tables/${encodeURIComponent(tableId)}/capacity`, 'PATCH', { capacity }),
  remove: (tableId: string) => client().authorizedRequest(`/workshop-tables/${encodeURIComponent(tableId)}`, 'DELETE'),
  assign: (projectId: string, tableId: string, expectedRevision: number) => client().authorizedRequest('/workshop-tables/assign', 'POST', { projectId, tableId, expectedRevision }),
  release: (projectId: string, expectedRevision: number) => client().authorizedRequest('/workshop-tables/release', 'POST', { projectId, expectedRevision }),
  swap: (firstProjectId: string, secondProjectId: string, firstRevision: number, secondRevision: number) => client().authorizedRequest('/workshop-tables/swap', 'POST', { firstProjectId, secondProjectId, firstRevision, secondRevision }),
  releaseAll: (termId: string, assignments: Clearance[]) => client().authorizedRequest('/workshop-tables/release-all', 'POST', {
    termId, assignments: assignments.map(({ id, revision }) => ({ projectId: id, expectedRevision: revision })),
  }),
}
