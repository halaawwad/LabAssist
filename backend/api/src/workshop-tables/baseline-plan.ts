import { originalFloor, type TableGeometry } from './table-layout';
export type BaselineTable = { id: string; shape: 'RECT' | 'ROUND'; capacity: number; geometry: TableGeometry };
export type TrialProject = { number: number; mode: 'TABLETOP' | 'FLOOR' | 'UNSPECIFIED'; width?: number; depth?: number; basis: 'DEMO' | 'USER' | 'UNKNOWN' };
export type BaselineOptions = { groupCount: number; projects: TrialProject[]; allowSmaller: boolean; roomWidth: number; roomDepth: number; aisle: number; clearance: number };
type Box = { x: number; y: number; w: number; h: number };
const scale = 70;
const bounds = (g: TableGeometry): Box => ({ x: g.cx - g.w / 2, y: g.cy - g.h / 2, w: g.w, h: g.h });
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;
const padded = (a: Box, p: number): Box => ({ x: a.x - p, y: a.y - p, w: a.w + 2 * p, h: a.h + 2 * p });

/** Use one metric scale for the adopted room and furniture. Reposition whole
 * baseline blocks without changing tabletop sizes or their internal joins.
 * Room dimensions are user-adopted, not a certified survey. */
export function baselinePlan(inventory: BaselineTable[], options: BaselineOptions, exploreRoundMoves = true) {
  const tables = inventory.map(t => ({ ...t, geometry: { ...t.geometry }, groups: [] as number[], proposed: false, replaced: false }));
  const groupByNumber = new Map(options.projects.map(p => [p.number, p]));
  const floorWidth = options.roomWidth * scale, floorHeight = options.roomDepth * scale;
  // Translate whole touching blocks into the measured room, never stretch a
  // tabletop or split a joined block. Only the trial copy is transformed.
  const remaining = new Set(tables.map(t => t.id));
  while (remaining.size) {
    const ids = [remaining.values().next().value!]; remaining.delete(ids[0]);
    for (let i = 0; i < ids.length; i++) for (const id of [...remaining]) {
      if (overlaps(padded(bounds(tables.find(t => t.id === ids[i])!.geometry), 1), bounds(tables.find(t => t.id === id)!.geometry))) { ids.push(id); remaining.delete(id); }
    }
    const members = tables.filter(t => ids.includes(t.id));
    const cx = members.reduce((n,t) => n+t.geometry.cx,0)/members.length, cy = members.reduce((n,t) => n+t.geometry.cy,0)/members.length;
    for (const t of members) { t.geometry.cx += cx * (floorWidth / originalFloor.width - 1); t.geometry.cy += cy * (floorHeight / originalFloor.height - 1); }
  }
  for (const t of tables) {
    const g = t.geometry;
    if (![g.cx, g.cy, g.w, g.h].every(Number.isFinite) || g.w <= 0 || g.h <= 0) throw Error('Existing table geometry is incomplete');
  }
  const corridors: Box[] = [{ x: floorWidth - 180, y: 50, w: 110, h: floorHeight - 100 }];
  // Find touching furniture islands, so a joined eight-table block is not
  // mistaken for eight independent stations with invented aisles between them.
  const pending = new Set(tables.filter(t => t.shape === 'RECT').map(t => t.id)), islands: Box[] = [];
  while (pending.size) {
    const ids = [pending.values().next().value!]; pending.delete(ids[0]);
    for (let i = 0; i < ids.length; i++) for (const id of [...pending]) {
      const a = bounds(tables.find(t => t.id === ids[i])!.geometry), b = bounds(tables.find(t => t.id === id)!.geometry);
      if (overlaps(padded(a, 1), b)) { ids.push(id); pending.delete(id); }
    }
    if (ids.length >= 4) {
      const boxes = ids.map(id => bounds(tables.find(t => t.id === id)!.geometry));
      const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
      islands.push({ x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y });
    }
  }
  islands.sort((a, b) => a.y - b.y);
  // The side gaps beside joined blocks are circulation routes, not spare desks.
  // Reserve the full lane, including access to the end seats.
  for (const island of islands) {
    corridors.push({ x: island.x - options.aisle * scale - 35, y: island.y - 35, w: options.aisle * scale + 35, h: island.h + 70 });
    corridors.push({ x: island.x + island.w, y: island.y - 35, w: options.aisle * scale + 35, h: island.h + 70 });
  }
  const warnings: string[] = [];
  for (let i = 1; i < islands.length; i++) {
    const top = islands[i - 1].y + islands[i - 1].h, bottom = islands[i].y, gap = bottom - top;
    if (gap > 0) {
      const h = Math.min(options.aisle * scale, gap);
      corridors.push({ x: 170, y: (top + bottom - h) / 2, w: Math.max(0, floorWidth - 220), h });
      if (options.aisle * scale > gap) warnings.push('BASELINE_AISLE_NARROW');
    }
  }
  const floors: { group: number; geometry: TableGeometry }[] = [];
  const unplaced: { group: number; reason: 'SPACE_OR_SIZE' | 'NEEDS_INFORMATION' }[] = [];
  const proposals: { id: string; width: number; depth: number; replaces: string | null }[] = [];
  function inRoom(b: Box) { return b.x >= 0 && b.y >= 0 && b.x + b.w <= floorWidth + 1e-6 && b.y + b.h <= floorHeight + 1e-6; }
  if (tables.some(t => !inRoom(bounds(t.geometry)))) warnings.push('BASELINE_OUTSIDE_ROOM');
  function surfaceFits(t: typeof tables[number], projects: TrialProject[]) {
    if (projects.some(p => p.mode === 'UNSPECIFIED')) return projects.every(p => p.mode === 'UNSPECIFIED');
    const inside = (r: Box) => {
      const g = t.geometry;
      if (r.x < -1e-6 || r.y < -1e-6 || r.x + r.w > g.w + 1e-6 || r.y + r.h > g.h + 1e-6) return false;
      return t.shape !== 'ROUND' || [r.x, r.x + r.w].every(x => [r.y, r.y + r.h].every(y => ((x - g.w / 2) / (g.w / 2)) ** 2 + ((y - g.h / 2) / (g.h / 2)) ** 2 <= 1 + 1e-8));
    };
    const variants = (p: TrialProject) => [{ w: p.width! * scale, h: p.depth! * scale }, { w: p.depth! * scale, h: p.width! * scale }];
    if (projects.length === 1) return variants(projects[0]).some(p => inside({ ...p, x: (t.geometry.w - p.w) / 2, y: (t.geometry.h - p.h) / 2 }));
    const gap = 0.1 * scale;
    return variants(projects[0]).some(a => variants(projects[1]).some(b => {
      const x = (t.geometry.w - a.w - b.w - gap) / 2, y = (t.geometry.h - Math.max(a.h, b.h)) / 2;
      const xx = (t.geometry.w - Math.max(a.w, b.w)) / 2, yy = (t.geometry.h - a.h - b.h - gap) / 2;
      return (inside({ ...a, x, y }) && inside({ ...b, x: x + a.w + gap, y })) || (inside({ ...a, x: xx, y: yy }) && inside({ ...b, x: xx, y: yy + a.h + gap }));
    }));
  }
  function findSpace(w: number, h: number, ignore?: string, extra: Box[] = []): TableGeometry | null {
    // A tabletop fitting does not imply that people can use it: allow two
    // occupied chair depths (0.5m each) and the requested clear aisle between
    // separate furniture stations. Joined existing blocks remain unchanged.
    const pad = Math.max(options.clearance, 1 + options.aisle) * scale;
    const obstacles = [...tables.filter(t => t.id !== ignore).map(t => padded(bounds(t.geometry), pad)), ...floors.map(f => padded(bounds(f.geometry), pad)), ...corridors, ...extra];
    // Search the lower room too; its round tables, chairs and wall furniture
    // remain obstacles rather than treating the whole lower band as unusable.
    for (let y = floorHeight - 105 - h; y >= 175; y -= 14) {
      for (let x = 210; x + w + 35 <= floorWidth - 180; x += 14) {
        const box = { x, y, w, h };
        if (inRoom(box) && !obstacles.some(o => overlaps(box, o))) return { cx: x + w / 2, cy: y + h / 2, w, h };
      }
    }
    return null;
  }
  const ordered = [...options.projects].sort((a, b) => (a.mode === 'UNSPECIFIED' ? 1 : 0) - (b.mode === 'UNSPECIFIED' ? 1 : 0) || (b.width ?? 0) * (b.depth ?? 0) - (a.width ?? 0) * (a.depth ?? 0) || a.number - b.number);
  for (const project of ordered) {
    const available = [...tables].sort((a, b) => (a.shape === 'ROUND' ? 1 : 0) - (b.shape === 'ROUND' ? 1 : 0) || a.id.localeCompare(b.id, undefined, { numeric: true }));
    let assigned = false;
    for (const t of available) {
      if (!inRoom(bounds(t.geometry)) || t.groups.length >= t.capacity) continue;
      if (project.mode === 'FLOOR') {
        if (t.groups.length) continue;
        const location = findSpace(project.width! * scale, project.depth! * scale);
        if (!location) continue;
        t.groups.push(project.number); floors.push({ group: project.number, geometry: location }); assigned = true; break;
      }
      if (t.groups.some(n => groupByNumber.get(n)!.mode === 'FLOOR')) continue;
      if (!surfaceFits(t, [...t.groups.map(n => groupByNumber.get(n)!), project])) continue;
      t.groups.push(project.number); assigned = true; break;
    }
    if (assigned) continue;
    if (project.mode === 'UNSPECIFIED') { unplaced.push({ group: project.number, reason: 'NEEDS_INFORMATION' }); continue; }
    const variants = [{ w: 140, h: 70 }, { w: 70, h: 140 }];
    if (options.allowSmaller && project.mode === 'TABLETOP') for (const [width, depth] of [[project.width!, project.depth!], [project.depth!, project.width!]]) {
      const w = Math.max(0.8, width) * scale, h = Math.max(0.6, depth) * scale;
      if (w <= 140 && h <= 70 && w * h < 9800) variants.unshift({ w, h });
    }
    for (const size of variants) {
      // Only round furniture may be replaced; existing rectangles never resize.
      const round = tables.find(t => t.shape === 'ROUND' && !t.groups.length &&
        inRoom({ x: t.geometry.cx - size.w / 2, y: t.geometry.cy - size.h / 2, w: size.w, h: size.h }) &&
        !tables.some(other => other.id !== t.id && overlaps(padded({ x: t.geometry.cx - size.w / 2, y: t.geometry.cy - size.h / 2, w: size.w, h: size.h }, options.clearance * scale), bounds(other.geometry))) &&
        !corridors.some(c => overlaps(c, { x: t.geometry.cx - size.w / 2, y: t.geometry.cy - size.h / 2, w: size.w, h: size.h })) &&
        !floors.some(f => overlaps(padded({ x: t.geometry.cx - size.w / 2, y: t.geometry.cy - size.h / 2, w: size.w, h: size.h }, Math.max(options.clearance, 1 + options.aisle) * scale), bounds(f.geometry))));
      const geometry = round ? { cx: round.geometry.cx, cy: round.geometry.cy, ...size } : findSpace(size.w, size.h);
      if (!geometry) continue;
      const candidate = { id: round?.id || `baseline-proposal-${proposals.length + 1}`, shape: 'RECT' as const, capacity: 1, geometry, groups: [] as number[], proposed: true, replaced: !!round };
      if (project.mode === 'TABLETOP' && !surfaceFits(candidate, [project])) continue;
      const floor = project.mode === 'FLOOR' ? findSpace(project.width! * scale, project.depth! * scale, round?.id, [padded(bounds(geometry), Math.max(options.clearance, 1 + options.aisle) * scale)]) : null;
      if (project.mode === 'FLOOR' && !floor) continue;
      candidate.groups.push(project.number);
      if (round) tables[tables.indexOf(round)] = candidate; else tables.push(candidate);
      if (floor) floors.push({ group: project.number, geometry: floor });
      proposals.push({ id: candidate.id, width: size.w / scale, depth: size.h / scale, replaces: round?.id ?? null });
      assigned = true; break;
    }
    if (!assigned) unplaced.push({ group: project.number, reason: 'SPACE_OR_SIZE' });
  }
  const result = { mode: 'baseline-simulation' as const, tables, projects: options.projects, requested: options.groupCount,
    relocations: [] as { id: string; from: TableGeometry; to: TableGeometry }[],
    placed: tables.reduce((sum, t) => sum + t.groups.length, 0), provisional: tables.flatMap(t => t.groups).filter(n => groupByNumber.get(n)!.mode === 'UNSPECIFIED').length,
    unplaced: unplaced.sort((a, b) => a.group - b.group), floors, proposals, warnings,
    roomArea: options.roomWidth * options.roomDepth, calibratedDrawingArea: floorWidth * floorHeight / (scale * scale),
    drawing: { width: floorWidth, height: floorHeight, unitsPerMeter: scale }, corridors };
  if (!exploreRoundMoves || !unplaced.some(p => p.reason === 'SPACE_OR_SIZE')) return result;
  // Before declaring no place, try compacting the movable round tables into
  // a lower row. Retain their identities, capacities and occupied groups; each
  // alternative is fully allocated again, not patched into an old result.
  let best = result;
  const rounds = inventory.filter(t => t.shape === 'ROUND');
  const gap = Math.max(options.clearance, 1 + options.aisle) * scale;
  const rowWidth = rounds.reduce((n,t) => n+t.geometry.w,0) + Math.max(0,rounds.length-1)*gap;
  const starts = new Set([360, floorWidth - 215 - rowWidth, (floorWidth-rowWidth)/2]);
  for(let start = 280; start + rowWidth <= floorWidth - 215; start += 70) starts.add(start);
  for (const start of starts) {
    let x = start;
    const moved = inventory.map(t => {
      if(t.shape !== 'ROUND') return t;
      const cx = x+t.geometry.w/2, cy = floorHeight-95-t.geometry.h/2; x += t.geometry.w+gap;
      return {...t,geometry:{...t.geometry,cx:cx*originalFloor.width/floorWidth,cy:cy*originalFloor.height/floorHeight}};
    });
    const candidate = baselinePlan(moved, options, false);
    const movedRounds = candidate.tables.filter(t => rounds.some(r => r.id === t.id));
    const valid = movedRounds.every(t => {
      const b = bounds(t.geometry);
      return inRoom(b) && b.y+b.h <= floorHeight-70 && b.x >= 175 && b.x+b.w <= floorWidth-180 &&
        !candidate.corridors.some(c => overlaps(b,c)) &&
        !candidate.tables.some(o => o.id !== t.id && overlaps(padded(b,gap-1e-6),bounds(o.geometry))) &&
        !candidate.floors.some(f => overlaps(padded(b,gap-1e-6),bounds(f.geometry)));
    });
    if(valid && candidate.placed > best.placed) best = candidate;
  }
  if(best !== result) best.relocations = best.tables.filter(t => rounds.some(r => r.id === t.id)).flatMap(t => {
    const before = result.tables.find(r => r.id === t.id)!;
    return Math.abs(before.geometry.cx-t.geometry.cx)+Math.abs(before.geometry.cy-t.geometry.cy)>0.01 ? [{id:t.id,from:before.geometry,to:t.geometry}] : [];
  });
  return best;
}
