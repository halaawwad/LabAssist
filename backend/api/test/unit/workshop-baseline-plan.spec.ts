import { baselinePlan, type BaselineTable, type TrialProject } from '../../src/workshop-tables/baseline-plan';
import { WorkshopTablesService } from '../../src/workshop-tables/workshop-tables.module';
import { Role } from '../../src/common/security/identity';
function originalTables(): BaselineTable[] {
  const landscape = (cx: number, cy: number) => ({ cx, cy, w: 140, h: 70 });
  const portrait = (cx: number, cy: number) => ({ cx, cy, w: 70, h: 140 });
  const block = (top: number) => [portrait(486, top + 70), ...[591, 731, 871].map(x => landscape(x, top + 35)), ...[591, 731, 871].map(x => landscape(x, top + 105)), portrait(976, top + 70)];
  const rectangles: BaselineTable[] = [...[325, 527, 728, 929, 1131].map(x => landscape(x, 117)), ...[169, 315, 461, 607].map(y => portrait(114, y)), ...block(233), ...block(485)]
    .map((geometry, i) => ({ id: `R${i + 1}`, shape: 'RECT' as const, capacity: 1, geometry }));
  return [...rectangles, ...[305, 731, 1120].map((cx, i) => ({ id: `C${i + 1}`, shape: 'ROUND' as const, capacity: 2, geometry: { cx, cy: 781, w: 122, h: 122 } }))];
}
function projects(count: number): TrialProject[] {
  return Array.from({ length: count }, (_, i) => { const size = [[0.4, 0.3], [0.8, 0.6], [1.5, 0.8]][i % 3]; return { number: i + 1, mode: 'TABLETOP', width: size[0], depth: size[1], basis: 'DEMO' }; });
}
const options = (count: number) => ({ groupCount: count, projects: projects(count), allowSmaller: true, roomWidth: 25, roomDepth: 15, aisle: 1, clearance: 0.4 });
describe('original layout with individual project sizes', () => {
  it('does not rescale a manually positioned metric table a second time',()=>{
    const geometry={cx:1400,cy:850,w:140,h:70,metricRoom:true};
    const result=baselinePlan([{id:'manual',shape:'RECT',capacity:1,geometry}],options(0));
    expect(result.tables[0].geometry).toEqual(geometry);
  });
  it.each([
    [0,0.4,0.3,'TABLETOP'],[12,0.3,0.2,'TABLETOP'],[25,2,1,'TABLETOP'],
    [40,0.9,0.7,'TABLETOP'],[60,0.4,0.3,'TABLETOP'],[10,3,2,'TABLETOP'],[12,2,1,'FLOOR'],
  ] as const)('keeps every group accounted for with %i groups of %im × %im (%s)', (count,width,depth,mode) => {
    const o=options(count);o.projects=o.projects.map(p=>({...p,width,depth,mode,basis:'USER'}));
    const inventory=originalTables(), before=JSON.stringify(inventory), result=baselinePlan(inventory,o);
    const ids=[...result.tables.flatMap(t=>t.groups),...result.unplaced.map(t=>t.group)].sort((a,b)=>a-b);
    expect(ids).toEqual(Array.from({length:count},(_,i)=>i+1));expect(new Set(ids).size).toBe(count);
    expect(result.placed+result.unplaced.length).toBe(count);expect(JSON.stringify(inventory)).toBe(before);
    if(width>2 && mode==='TABLETOP') expect(result.unplaced).toHaveLength(count);
    for(const t of result.tables.filter(t=>t.proposed)) for(const c of result.corridors) {
      expect(t.geometry.cx+t.geometry.w/2<=c.x || t.geometry.cx-t.geometry.w/2>=c.x+c.w || t.geometry.cy+t.geometry.h/2<=c.y || t.geometry.cy-t.geometry.h/2>=c.y+c.h).toBe(true);
    }
    for(const t of result.tables.filter(t=>t.proposed && !t.replaced)) for(const other of result.tables.filter(o=>o.id!==t.id)) {
      expect(Math.max(Math.abs(t.geometry.cx-other.geometry.cx)-(t.geometry.w+other.geometry.w)/2,Math.abs(t.geometry.cy-other.geometry.cy)-(t.geometry.h+other.geometry.h)/2)).toBeGreaterThanOrEqual(140-1e-6);
    }
    for(const f of result.floors) {
      for(const t of result.tables) expect(Math.max(Math.abs(f.geometry.cx-t.geometry.cx)-(f.geometry.w+t.geometry.w)/2,Math.abs(f.geometry.cy-t.geometry.cy)-(f.geometry.h+t.geometry.h)/2)).toBeGreaterThanOrEqual(140-1e-6);
      for(const c of result.corridors) expect(f.geometry.cx+f.geometry.w/2<=c.x || f.geometry.cx-f.geometry.w/2>=c.x+c.w || f.geometry.cy+f.geometry.h/2<=c.y || f.geometry.cy-f.geometry.h/2>=c.y+c.h).toBe(true);
    }
    expect(result.unplaced.every(t=>t.reason==='SPACE_OR_SIZE')).toBe(true);
  });
  it('places all 30 numbered groups without turning the original joined blocks into rows', () => {
    const inventory = originalTables(), before = JSON.stringify(inventory), result = baselinePlan(inventory, options(30));
    expect(result.placed).toBe(30); expect(result.unplaced).toEqual([]); expect(result.proposals).toEqual([]);
    expect(result.tables.flatMap(t => t.groups).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    for (const t of inventory) expect(result.tables.find(r => r.id === t.id)?.geometry).toMatchObject({ w: t.geometry.w, h: t.geometry.h });
    const left = result.tables.find(t => t.id === 'R11')!.geometry, right = result.tables.find(t => t.id === 'R12')!.geometry;
    expect(right.cx - left.cx).toBeCloseTo(140); expect(right.cy).toBeCloseTo(left.cy);
    expect(left.w / result.drawing.unitsPerMeter).toBe(2);
    expect(left.h / result.drawing.unitsPerMeter).toBe(1);
    expect(JSON.stringify(inventory)).toBe(before);
  });
  it('keeps unplaced group IDs visible and distinguishes missing dimensions from space faults', () => {
    const o = options(45); o.projects = o.projects.map(p => ({ number: p.number, mode: 'UNSPECIFIED', basis: 'UNKNOWN' }));
    const result = baselinePlan(originalTables(), o);
    expect(result.placed).toBe(31); expect(result.provisional).toBe(31);
    expect(result.unplaced).toHaveLength(14); expect(result.unplaced.every(p => p.reason === 'NEEDS_INFORMATION')).toBe(true);
    expect(result.proposals).toEqual([]);
  });
  it('supports differently sized floor/table projects and rejects an unsupported over-sized desktop', () => {
    const o = options(3); o.projects = [{ number: 1, mode: 'FLOOR', width: 2, depth: 1, basis: 'USER' }, { number: 2, mode: 'TABLETOP', width: 3, depth: 2, basis: 'USER' }, { number: 3, mode: 'TABLETOP', width: 0.4, depth: 0.3, basis: 'USER' }];
    const result = baselinePlan(originalTables(), o);
    // The old placement occupied chair/circulation space beside an island.
    expect(result.floors.map(f => f.group)).toEqual([1]); expect(result.unplaced).toContainEqual({ group: 2, reason: 'SPACE_OR_SIZE' });
    expect(result.tables.some(t => t.groups.includes(3))).toBe(true);
    for (const f of result.floors) for (const t of result.tables) expect(Math.abs(f.geometry.cx - t.geometry.cx) >= (f.geometry.w + t.geometry.w) / 2 || Math.abs(f.geometry.cy - t.geometry.cy) >= (f.geometry.h + t.geometry.h) / 2).toBe(true);
  });
  it('does not fill the side circulation lanes with small tables for 40 groups', () => {
    const result = baselinePlan(originalTables(), options(40));
    expect(result.unplaced).toEqual([]);
    expect(result.placed).toBe(40);
    expect(result.relocations).toHaveLength(3);
    expect(result.proposals.length).toBeGreaterThan(0);
    expect(result.tables.some(t => t.proposed && t.geometry.cy > 900)).toBe(true);
    for (const t of result.tables.filter(t => t.proposed && !t.replaced)) {
      const b = { left: t.geometry.cx - t.geometry.w / 2, right: t.geometry.cx + t.geometry.w / 2, top: t.geometry.cy - t.geometry.h / 2, bottom: t.geometry.cy + t.geometry.h / 2 };
      for (const c of result.corridors) expect(b.left >= c.x + c.w || b.right <= c.x || b.top >= c.y + c.h || b.bottom <= c.y).toBe(true);
      for (const other of result.tables.filter(o => o.id !== t.id)) {
        const dx = Math.abs(t.geometry.cx - other.geometry.cx) - (t.geometry.w + other.geometry.w) / 2;
        const dy = Math.abs(t.geometry.cy - other.geometry.cy) - (t.geometry.h + other.geometry.h) / 2;
        expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(140 - 1e-6);
      }
    }
    expect(result.placed + result.unplaced.length).toBe(40);
  });
  it('reallocates every group after compacting rounds without moving the fixed rectangular blocks', () => {
    const inventory = originalTables(), before = JSON.stringify(inventory), o = options(40);
    const fixed = baselinePlan(inventory,o,false), packed = baselinePlan(inventory,o);
    expect(packed.placed).toBeGreaterThan(fixed.placed);
    expect(packed.tables.flatMap(t=>t.groups).sort((a,b)=>a-b)).toEqual(Array.from({length:40},(_,i)=>i+1));
    for(const t of fixed.tables.filter(t=>!t.proposed && t.shape==='RECT')) expect(packed.tables.find(p=>p.id===t.id)?.geometry).toEqual(t.geometry);
    for(const t of packed.tables.filter(t=>t.shape==='ROUND')) for(const other of packed.tables.filter(o=>o.id!==t.id)) {
      const dx=Math.abs(t.geometry.cx-other.geometry.cx)-(t.geometry.w+other.geometry.w)/2;
      const dy=Math.abs(t.geometry.cy-other.geometry.cy)-(t.geometry.h+other.geometry.h)/2;
      expect(Math.max(dx,dy)).toBeGreaterThanOrEqual(140-1e-6);
    }
    expect(JSON.stringify(inventory)).toBe(before);
  });
  it('uses genuine lower free space when the lower furniture is absent', () => {
    const inventory = originalTables().filter(t => t.shape !== 'ROUND');
    const o = options(26);
    o.projects = o.projects.map(p => ({ ...p, width: 0.4, depth: 0.3 }));
    const result = baselinePlan(inventory, o);
    expect(result.tables.some(t => t.proposed && t.geometry.cy > 680)).toBe(true);
  });
  it('does not treat a round tabletop as its whole rectangular bounding box', () => {
    const inventory: BaselineTable[] = [{ id: 'C', shape: 'ROUND', capacity: 2, geometry: { cx: 61, cy: 61, w: 122, h: 122 } }];
    const o = { ...options(1), allowSmaller: false, roomWidth: 25, roomDepth: 15, projects: [{ number: 1, mode: 'TABLETOP' as const, width: 1.7, depth: 1, basis: 'USER' as const }] };
    const tooWide = baselinePlan(inventory, o);
    expect(tooWide.tables.filter(t => t.shape === 'ROUND').flatMap(t => t.groups)).toEqual([]);
    expect(baselinePlan(inventory, { ...o, projects: [{ ...o.projects[0], width: 1.2, depth: 1.2 }] }).placed).toBe(1);
    const replacement = baselinePlan(inventory, { ...o, allowSmaller: true });
    expect(replacement.tables[0]).toMatchObject({ shape: 'RECT', replaced: true });
  });
  it('never resizes or moves fixed rectangles and never duplicates or hides any of 200 groups', () => {
    const inventory = originalTables(), o = options(200); o.projects = o.projects.map(p => ({ ...p, width: 2, depth: 1 }));
    const result = baselinePlan(inventory, o), assigned = result.tables.flatMap(t => t.groups), all = [...assigned, ...result.unplaced.map(p => p.group)];
    expect(new Set(all).size).toBe(200); expect(all).toHaveLength(200); expect(result.unplaced.length).toBeGreaterThan(0);
    for (const t of inventory.filter(t => t.shape === 'RECT')) expect(result.tables.find(r => r.id === t.id)?.geometry).toMatchObject({ w: t.geometry.w, h: t.geometry.h });
    for (const t of result.tables.filter(t => t.proposed)) for (const other of result.tables) if (t !== other) expect(Math.abs(t.geometry.cx - other.geometry.cx) >= (t.geometry.w + other.geometry.w) / 2 || Math.abs(t.geometry.cy - other.geometry.cy) >= (t.geometry.h + other.geometry.h) / 2).toBe(true);
  });
  it('draws the adopted full room dimensions using the same scale as the benches', () => {
    const result = baselinePlan(originalTables(), options(0));
    expect(result.roomArea).toBe(375); expect(result.calibratedDrawingArea).toBe(375);
    expect(result.drawing).toEqual({ width: 1750, height: 1050, unitsPerMeter: 70 });
  });
  it('guards roles and duplicate profiles before reading inventory', async () => {
    const query = jest.fn().mockResolvedValue(originalTables()), service = new WorkshopTablesService({ $queryRaw: query } as never);
    const actor = { id: 'm', role: Role.WORKSHOP_MANAGER } as never;
    await expect(service.baselineSandbox({ id: 's', role: Role.STUDENT } as never, options(1))).rejects.toMatchObject({ status: 403 });
    await expect(service.baselineSandbox(actor, { ...options(2), projects: [projects(1)[0], projects(1)[0]] })).rejects.toMatchObject({ status: 400 });
    expect(query).not.toHaveBeenCalled();
    expect((await service.baselineSandbox(actor, options(30))).placed).toBe(30);
    expect(query.mock.calls[0][0].join('')).not.toMatch(/INSERT|UPDATE|DELETE/);
  });
});
