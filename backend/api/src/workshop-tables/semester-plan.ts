import { createHash } from 'node:crypto';
import { type TableGeometry } from './table-layout';
import { nextApprovedTableGeometry } from './manual-placement';

export type PlanningTable = { id: string; shape: string; capacity: number; geometry: TableGeometry; occupants: string[] };
export type PlanningGroup = { id: string; name: string; tableId: string | null; revision: number };
export type PlanningOptions = { termId: string; capacity: number; spareGroups: number };

/** Capacity is measured in project groups. Existing allocations (including other terms) stay put. */
export function semesterPlan(tables: PlanningTable[], groups: PlanningGroup[], options: PlanningOptions) {
  const ordered = [...tables].sort((a, b) => a.id.localeCompare(b.id));
  for (const table of ordered) {
    const g = table.geometry;
    if (!g || ![g.cx, g.cy, g.w, g.h].every(Number.isFinite) || g.w <= 0 || g.h <= 0) throw new Error('Existing table geometry is incomplete');
    if (!Number.isInteger(table.capacity) || table.capacity < table.occupants.length || table.capacity < 1) throw new Error('Existing table capacity is inconsistent');
  }
  const roster = [...groups].sort((a, b) => a.id.localeCompare(b.id));
  const snapshot = createHash('sha256').update(JSON.stringify({ tables: ordered, groups: roster, options })).digest('hex');
  const working = ordered.map(t => ({ ...t, occupants: [...t.occupants] }));
  const additions: PlanningTable[] = [];
  const assignments: { projectId: string; name: string; tableId: string; expectedRevision: number }[] = [];
  const unplaced: string[] = [];
  for (const group of roster.filter(g => !g.tableId)) {
    let table = working.find(t => t.occupants.length < t.capacity);
    if (!table) {
      try {
        table = { id: `T-plan-${snapshot.slice(0, 24)}-${additions.length + 1}`, shape: 'RECT', capacity: options.capacity,
          geometry: nextApprovedTableGeometry(working, 'RECT'), occupants: [] };
        working.push(table); additions.push(table);
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'No available space in the workshop') throw error;
        unplaced.push(group.id); continue;
      }
    }
    table.occupants.push(group.id);
    assignments.push({ projectId: group.id, name: group.name, tableId: table.id, expectedRevision: group.revision });
  }
  // Retain requested spare group places; remove only genuinely empty tables.
  let spare = working.reduce((sum, t) => sum + t.capacity - t.occupants.length, 0);
  while (!unplaced.length && spare < options.spareGroups) {
    try {
      const table: PlanningTable = { id: `T-plan-${snapshot.slice(0, 24)}-${additions.length + 1}`, shape: 'RECT', capacity: options.capacity,
        geometry: nextApprovedTableGeometry(working, 'RECT'), occupants: [] };
      working.push(table); additions.push(table); spare += table.capacity;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'No available space in the workshop') throw error;
      break;
    }
  }
  const removals: string[] = [];
  for (const table of [...working].reverse()) {
    // The original workshop is the reference layout, not surplus furniture
    // simply because this semester has fewer groups. Keep all existing R1–R25
    // benches and C1–C3 round tables in the suggestion.
    if (/^(?:R(?:[1-9]|1\d|2[0-5])|C[1-3])$/.test(table.id)) continue;
    if (!table.occupants.length && spare - table.capacity >= options.spareGroups) {
      removals.push(table.id); spare -= table.capacity;
    }
  }
  const resultTables = working.filter(t => !removals.includes(t.id));
  return { snapshot, options, baseTableIds:ordered.filter(t=>/^(?:R(?:[1-9]|1\d|2[0-5])|C[1-3])$/.test(t.id)).map(t=>t.id), groupCount: roster.length, existingAssignments: roster.filter(g => g.tableId).length,
    assignments, additions, removals, unplaced, spareGroups: spare, spareShortfall: Math.max(0, options.spareGroups - spare),
    currentTableCount: tables.length, proposedTableCount: resultTables.length,
    currentCapacity: tables.reduce((n, t) => n + t.capacity, 0), proposedCapacity: resultTables.reduce((n, t) => n + t.capacity, 0),
    tables: resultTables };
}
