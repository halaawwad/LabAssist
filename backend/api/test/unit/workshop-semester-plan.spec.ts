import { semesterPlan, type PlanningTable } from '../../src/workshop-tables/semester-plan';

const options = { termId: 'term', capacity: 2, spareGroups: 0 };
const group = (id: string, tableId: string | null = null) => ({ id, name: id, tableId, revision: -1 });
const table = (id: string, occupants: string[] = [], capacity = 2): PlanningTable => ({ id, shape: 'RECT', capacity, occupants, geometry: { cx: 350, cy: 250, w: 140, h: 70 } });
describe('semester allocation planning', () => {
  it('retains the original base furniture even for an empty or small semester',()=>{
    const base=[...Array.from({length:25},(_,i)=>table(`R${i+1}`,[],1)),...Array.from({length:3},(_,i)=>({...table(`C${i+1}`),shape:'ROUND',geometry:{cx:300+i*300,cy:780,w:122,h:122}}))];
    const result=semesterPlan(base,[group('one')],options);
    expect(result.baseTableIds).toHaveLength(28);expect(result.tables).toHaveLength(28);expect(result.removals).toEqual([]);
    for(const t of result.tables)expect(t.geometry).toEqual(base.find(b=>b.id===t.id)?.geometry);
    expect(semesterPlan(base,[],options).tables).toHaveLength(28);
  });
  it('counts groups rather than assuming a fixed 25 and fills vacancies first', () => {
    const plan = semesterPlan([table('a', ['other-term'])], [group('one')], options);
    expect(plan.groupCount).toBe(1); expect(plan.assignments[0].tableId).toBe('a');
    expect(plan.additions).toHaveLength(0); expect(plan.tables[0].occupants).toEqual(['other-term', 'one']);
  });
  it('preserves allocated groups and removes only empty surplus furniture', () => {
    const plan = semesterPlan([table('a', ['one']), { ...table('b'), geometry: { cx: 900, cy: 450, w: 140, h: 70 } }], [group('one', 'a')], options);
    expect(plan.assignments).toHaveLength(0); expect(plan.removals).toEqual(['b']); expect(plan.existingAssignments).toBe(1);
  });
  it('adds non-overlapping tables and respects capacity', () => {
    const plan = semesterPlan([], Array.from({ length: 7 }, (_, i) => group(String(i))), options);
    expect(plan.additions).toHaveLength(4); expect(plan.unplaced).toEqual([]);
    expect(plan.tables.every(t => t.occupants.length <= t.capacity)).toBe(true);
    for (const a of plan.tables) for (const b of plan.tables) if (a !== b) expect(Math.abs(a.geometry.cx - b.geometry.cx) >= 210 || Math.abs(a.geometry.cy - b.geometry.cy) >= 140).toBe(true);
  });
  it('reports map exhaustion instead of inventing physical space', () => {
    // The usable room is now 25 × 15m, not the old cropped placement area.
    const plan = semesterPlan([{ ...table('wall', ['reserved'], 1), geometry: { cx: 875, cy: 525, w: 1750, h: 1050 } }], [group('one')], options);
    expect(plan.unplaced).toEqual(['one']); expect(plan.removals).toEqual([]);
  });
  it('reserves requested spare capacity and handles empty semesters', () => {
    expect(semesterPlan([], [], { ...options, spareGroups: 3 }).spareGroups).toBe(4);
    expect(semesterPlan([table('a')], [], options).removals).toEqual(['a']);
  });
  it('rejects undocumented geometry and overbooked existing tables', () => {
    expect(() => semesterPlan([{ ...table('a'), geometry: {} as never }], [], options)).toThrow(/geometry/);
    expect(() => semesterPlan([table('a', ['one', 'two'], 1)], [], options)).toThrow(/capacity/);
  });
  it('does not mutate inputs and invalidates approval for roster, occupancy, geometry or option changes', () => {
    const tables = [table('a')]; const groups = [group('one')]; const before = JSON.stringify({ tables, groups });
    const first = semesterPlan(tables, groups, options);
    expect(JSON.stringify({ tables, groups })).toBe(before);
    expect(semesterPlan(tables, groups, options)).toEqual(first);
    for (const next of [semesterPlan(tables, [...groups, group('two')], options), semesterPlan([table('a', ['other'])], groups, options), semesterPlan([], groups, options), semesterPlan(tables, groups, { ...options, spareGroups: 1 })]) expect(next.snapshot).not.toBe(first.snapshot);
  });
});
