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
  proposed?: boolean
  displayCode?: string
  analysisStatus?: 'conditional' | 'checked'
}
export type TableProject = { id: string; name: string; projectNumber: string | null; termId: string; tableId: string | null; revision: number; members?: { id: string; name: string }[] }
export type Clearance = { id: string; name: string; tableId: string; revision: number; outstanding: number; damaged: number; missing: number }
export type WorkshopTerm = { id: string; name: string; isCurrent: boolean; eligibleGroupCount: number }

export type SemesterPlan = {
  baseTableIds?:string[]
  snapshot: string; options: { termId: string; capacity: number; spareGroups: number }
  groupCount: number; existingAssignments: number; currentTableCount: number; proposedTableCount: number
  currentCapacity: number; proposedCapacity: number; spareGroups: number; spareShortfall: number
  assignments: { projectId: string; name: string; tableId: string; expectedRevision: number }[]
  additions: { id: string }[]; removals: string[]; unplaced: string[]
  tables: (Omit<LiveTable, 'assignments'> & { occupants: string[] })[]
}
export type TrialProject = { number: number; mode: 'TABLETOP' | 'FLOOR' | 'UNSPECIFIED'; width?: number; depth?: number; basis: 'DEMO' | 'USER' | 'UNKNOWN' }
export type BaselineOptions = { groupCount: number; projects: TrialProject[]; allowSmaller: boolean; roomWidth: number; roomDepth: number; aisle: number; clearance: number }
export type BaselinePlan = { relocations?: { id: string; from: LiveTable["geometry"]; to: LiveTable["geometry"] }[]; drawing?: { width: number; height: number; unitsPerMeter: number }; tables: { id: string; shape: 'RECT' | 'ROUND'; capacity: number; geometry: LiveTable['geometry']; groups: number[]; proposed: boolean; replaced: boolean }[]; projects: TrialProject[]; requested: number; placed: number; provisional: number; unplaced: { group: number; reason: 'SPACE_OR_SIZE' | 'NEEDS_INFORMATION' }[]; floors: { group: number; geometry: LiveTable['geometry'] }[]; proposals: { id: string; width: number; depth: number; replaces: string | null }[]; warnings: string[]; roomArea: number; calibratedDrawingArea: number }
const client = () => webClient(import.meta.env)
const draftTables = (plan:SemesterPlan) => plan.tables.map(t=>({id:t.id,shape:t.shape,capacity:t.capacity,geometry:{cx:t.geometry.cx,cy:t.geometry.cy,w:t.geometry.w,h:t.geometry.h}}))
export type MetricOptions = { groupCount: number; capacity: number; spareGroups: number; roomWidth: number; roomDepth: number; tableWidth: number; tableDepth: number; projectWidth: number; projectDepth: number; workClearance: number; aisle: number; wallMargin: number; serviceDepth: number; allowSmaller: boolean; smallMinWidth: number; smallMinDepth: number }
export type MetricPlan = { options: MetricOptions; roomArea: number; usableArea: number; reservedArea: number; maximumGroups: number; groupsPerTable: number; placedGroups: number; unplacedGroups: number; proposedTables: number; spareShortfall: number; currentTables: number; additionalTablesNeeded: number; newTables: number; replacedRoundTables: number; unusedRoundTables: number; fixedTableCount: number; fixedFurnitureFits: boolean; tableProposals: { width: number; depth: number; count: number; smaller: boolean }[]; workZone: { x: number; y: number; width: number; depth: number }; placements: { x: number; y: number; width: number; depth: number; groups: number[]; rotated: boolean; fixedId: string | null; smaller: boolean; tableWidth: number; tableDepth: number; table: { x: number; y: number; width: number; depth: number }; project: { x: number; y: number; width: number; depth: number } | null }[] }
const termQuery = (termId: string) => `?termId=${encodeURIComponent(termId)}`

export const workshopTablesApi = {
  manualMove: (table:LiveTable, geometry:LiveTable['geometry']) => client().authorizedRequest(`/workshop-tables/${encodeURIComponent(table.id)}/position`,'PATCH',{cx:geometry.cx,cy:geometry.cy,rotated:geometry.w!==table.geometry.w,expectedGeometry:JSON.stringify(table.geometry),approved:true}),
  manualCreate: (shape:LiveTable['shape'],geometry:LiveTable['geometry']) => client().authorizedRequest('/workshop-tables/manual','POST',{shape,capacity:1,cx:geometry.cx,cy:geometry.cy,rotated:shape==='RECT'&&geometry.h>geometry.w,approved:true}),
  baselineSandbox: (options: BaselineOptions) => client().authorizedRequest<BaselinePlan>('/workshop-tables/plan/baseline-sandbox', 'POST', options),
  metricSandbox: (options: MetricOptions) => client().authorizedRequest<MetricPlan>('/workshop-tables/plan/metric-sandbox', 'POST', options),
  sandbox: (options: { groupCount: number; capacity: number; spareGroups: number; layout: 'CURRENT' | 'NEW' }) => client().authorizedRequest<SemesterPlan>('/workshop-tables/plan/sandbox', 'POST', options),
  plan: (termId: string, capacity: number, spareGroups: number) => client().authorizedRequest<SemesterPlan>('/workshop-tables/plan', 'POST', { termId, capacity, spareGroups }),
  applyPlan: (plan: SemesterPlan, edited=false) => client().authorizedRequest<SemesterPlan>('/workshop-tables/plan/apply', 'POST', { ...plan.options, snapshot: plan.snapshot, approved: true, ...(edited?{editedTables:draftTables(plan)}:{}) }),
  previewPlanEdits: (plan:SemesterPlan) => client().authorizedRequest<SemesterPlan>('/workshop-tables/plan/preview-edits','POST',{...plan.options,snapshot:plan.snapshot,editedTables:draftTables(plan)}),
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
