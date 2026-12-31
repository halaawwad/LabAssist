export type MetricOptions = {
  groupCount: number; capacity: number; spareGroups: number;
  roomWidth: number; roomDepth: number; tableWidth: number; tableDepth: number;
  projectWidth: number; projectDepth: number; workClearance: number;
  aisle: number; wallMargin: number; serviceDepth: number;
  allowSmaller: boolean; smallMinWidth: number; smallMinDepth: number;
};
type Rect = { x: number; y: number; width: number; depth: number };
type Station = { w: number; d: number; table: Rect; project: Rect | null; tableWidth: number; tableDepth: number; slots: number; rotated: boolean; smaller: boolean };
type Placement = Rect & { groups: number[]; fixedId: string | null; tableWidth: number; tableDepth: number; rotated: boolean; smaller: boolean; table: Rect; project: Rect | null };
const cm = (v: number) => Math.round(v * 100);
const meters = (r: Rect): Rect => ({ x: r.x / 100, y: r.y / 100, width: r.width / 100, depth: r.depth / 100 });

/** Bounded parallel-row search, in integer centimetres. Preserves every fixed
 * 2x1m bench. The reported capacity is for evaluated layouts, not a proof of
 * globally optimal packing or certified safety/egress compliance. */
export function metricPlan(input: MetricOptions, fixedIds: string[] = [], replaceableIds: string[] = []) {
  const rw = cm(input.roomWidth), rd = cm(input.roomDepth), aisle = cm(input.aisle), margin = cm(input.wallMargin), service = cm(input.serviceDepth);
  const tw = 200, td = 100, pw = cm(input.projectWidth), pd = cm(input.projectDepth), clearance = cm(input.workClearance);
  const zone = { x: margin + aisle, y: margin + aisle, width: Math.max(0, rw - margin * 2 - aisle), depth: Math.max(0, rd - margin * 2 - aisle - service) };
  const orientations = [{ w: pw, d: pd }, { w: pd, d: pw }];
  const fits = (w: number, d: number) => orientations.find(p => p.w <= w && p.d <= d);
  const slotsFor = (w: number, d: number) => input.capacity === 2 && orientations.some(a => orientations.some(b =>
    (a.w + b.w <= w && Math.max(a.d, b.d) <= d) || (Math.max(a.w, b.w) <= w && a.d + b.d <= d))) ? 2 : 1;
  function shapes(w: number, d: number, enabled: boolean): Station[] {
    const p = fits(w, d), bases: { w: number; d: number; table: Rect; project: Rect | null }[] = [];
    const table = { x: clearance, y: clearance, width: w, depth: d };
    if (!enabled || p) bases.push({ w: w + 2 * clearance, d: d + 2 * clearance, table,
      project: enabled && p ? { x: clearance + (w - p.w) / 2, y: clearance + (d - p.d) / 2, width: p.w, depth: p.d } : null });
    else for (const p of orientations) {
      // A project too large for the bench gets separate floor space beside it.
      bases.push({ w: w + p.w + 3 * clearance, d: Math.max(d, p.d) + 2 * clearance, table,
        project: { x: w + 2 * clearance, y: clearance, width: p.w, depth: p.d } });
      bases.push({ w: Math.max(w, p.w) + 2 * clearance, d: d + p.d + 3 * clearance, table,
        project: { x: clearance, y: d + 2 * clearance, width: p.w, depth: p.d } });
    }
    const result: Station[] = [];
    for (const b of bases) for (const rotated of [false, true]) {
      const rotate = (r: Rect): Rect => rotated ? { x: b.d - r.y - r.depth, y: r.x, width: r.depth, depth: r.width } : r;
      const s: Station = { w: rotated ? b.d : b.w, d: rotated ? b.w : b.d, table: rotate(b.table), project: b.project && rotate(b.project),
        tableWidth: w, tableDepth: d, slots: enabled ? slotsFor(w, d) : 0, rotated, smaller: w * d < tw * td };
      if (!result.some(r => r.w === s.w && r.d === s.d)) result.push(s);
    }
    return result;
  }
  const active = shapes(tw, td, true), idle = shapes(tw, td, false), candidates = [...active];
  if (input.allowSmaller) {
    const bounds = [...orientations];
    if (input.capacity === 2) for (const a of orientations) for (const b of orientations) bounds.push({ w: a.w + b.w, d: Math.max(a.d, b.d) }, { w: Math.max(a.w, b.w), d: a.d + b.d });
    for (const b of bounds) for (const p of [b, { w: b.d, d: b.w }]) {
      const w = Math.max(cm(input.smallMinWidth), p.w), d = Math.max(cm(input.smallMinDepth), p.d);
      if (w <= tw && d <= td && w * d < tw * td) for (const s of shapes(w, d, true)) {
        if (!candidates.some(c => c.w === s.w && c.d === s.d && c.slots >= s.slots)) candidates.push(s);
      }
    }
  }
  const rowCache = new Map<string, { slots: number; items: Station[] }>();
  function fillRow(width: number, height: number) {
    const key = `${width}:${height}`;
    if (rowCache.has(key)) return rowCache.get(key)!;
    const eligible = candidates.filter(s => s.w <= width && s.d <= height);
    const best = new Int32Array(width + 1), pick = new Int16Array(width + 1).fill(-1);
    for (let x = 1; x <= width; x++) {
      best[x] = best[x - 1];
      for (let i = 0; i < eligible.length; i++) if (eligible[i].w <= x && best[x - eligible[i].w] + eligible[i].slots > best[x]) {
        best[x] = best[x - eligible[i].w] + eligible[i].slots; pick[x] = i;
      }
    }
    const items: Station[] = [];
    for (let x = width; x > 0;) { const i = pick[x]; if (i < 0) x--; else { items.push(eligible[i]); x -= eligible[i].w; } }
    const result = { slots: best[width], items }; rowCache.set(key, result); return result;
  }
  const freeRows = [...new Set(candidates.filter(s => s.w <= zone.width && s.d <= zone.depth).map(s => s.d))]
    .map(height => ({ height, ...fillRow(zone.width, height) }));
  function fillDepth(depth: number) {
    const budget = Math.max(0, depth + aisle), best = new Int32Array(budget + 1), pick = new Int16Array(budget + 1).fill(-1);
    for (let y = 1; y <= budget; y++) {
      best[y] = best[y - 1];
      for (let i = 0; i < freeRows.length; i++) { const cost = freeRows[i].height + aisle;
        if (cost <= y && best[y - cost] + freeRows[i].slots > best[y]) { best[y] = best[y - cost] + freeRows[i].slots; pick[y] = i; }
      }
    }
    const rows: typeof freeRows = [];
    for (let y = budget; y > 0;) { const i = pick[y]; if (i < 0) y--; else { rows.push(freeRows[i]); y -= freeRows[i].height + aisle; } }
    return { slots: best[budget], rows };
  }
  type Row = { a: number; e: number; active: Station; idle: Station; width: number; height: number };
  const count = fixedIds.length, patterns = new Map<string, Row>();
  for (const a of active) for (const e of idle) for (let na = 0; na <= Math.min(count, Math.floor(zone.width / a.w)); na++) {
    for (let ne = 0; ne <= Math.min(count - na, Math.floor((zone.width - na * a.w) / e.w)); ne++) {
      if (!na && !ne) continue;
      const height = Math.max(na ? a.d : 0, ne ? e.d : 0), width = na * a.w + ne * e.w;
      if (height > zone.depth) continue;
      const key = `${na}:${ne}:${height}`, old = patterns.get(key);
      if (!old || old.width > width) patterns.set(key, { a: na, e: ne, active: a, idle: e, width, height });
    }
  }
  const rowOptions = [...patterns.values()], stride = count + 1;
  const costs = new Float64Array(stride * stride).fill(Infinity), choices = new Int32Array(costs.length).fill(-1);
  costs[0] = 0;
  for (let a = 0; a <= count; a++) for (let e = 0; a + e <= count; e++) {
    const here = a * stride + e;
    if (!Number.isFinite(costs[here])) continue;
    for (let i = 0; i < rowOptions.length; i++) {
      const r = rowOptions[i], na = a + r.a, ne = e + r.e;
      if (na + ne > count) continue;
      const cost = costs[here] + r.height + aisle, index = na * stride + ne;
      if (cost <= zone.depth + aisle && cost < costs[index]) { costs[index] = cost; choices[index] = i; }
    }
  }
  let chosen: { rows: Row[]; free: ReturnType<typeof fillDepth>; slots: number; active: number } | null = null;
  for (let a = 0; a <= count; a++) {
    let aa = a, ee = count - a, index = aa * stride + ee;
    if (!Number.isFinite(costs[index])) continue;
    const rows: Row[] = [];
    while (aa || ee) { const r = rowOptions[choices[index]]; rows.push(r); aa -= r.a; ee -= r.e; index = aa * stride + ee; }
    const free = fillDepth(zone.depth - costs[a * stride + count - a]);
    const slots = a * active[0].slots + rows.reduce((sum, r) => sum + fillRow(zone.width - r.width, r.height).slots, 0) + free.slots;
    if (!chosen || slots > chosen.slots || (slots === chosen.slots && a > chosen.active)) chosen = { rows, free, slots, active: a };
  }
  const maximumGroups = chosen?.slots ?? 0, placedGroups = Math.min(input.groupCount, maximumGroups);
  const placements: Placement[] = []; let nextGroup = 1, fixedIndex = 0;
  let spare = Math.min(input.spareGroups, Math.max(0, maximumGroups - placedGroups));
  function place(s: Station, x: number, y: number, fixed: boolean, enabled = true) {
    if (!fixed && nextGroup > placedGroups && spare <= 0) return;
    const groups: number[] = [];
    if (enabled) for (let i = 0; i < s.slots; i++) { if (nextGroup <= placedGroups) groups.push(nextGroup++); else if (spare > 0) spare--; }
    placements.push({ x: x / 100, y: y / 100, width: s.w / 100, depth: s.d / 100, groups,
      fixedId: fixed ? fixedIds[fixedIndex++] : null, tableWidth: s.tableWidth / 100, tableDepth: s.tableDepth / 100,
      rotated: s.rotated, smaller: s.smaller, table: meters(s.table), project: s.project && meters(s.project) });
  }
  let y = zone.y;
  if (chosen) {
    for (const row of chosen.rows) {
      let x = zone.x;
      for (let i = 0; i < row.a; i++) { place(row.active, x, y, true); x += row.active.w; }
      for (let i = 0; i < row.e; i++) { place(row.idle, x, y, true, false); x += row.idle.w; }
      y += row.height + aisle;
    }
    y = zone.y;
    for (const row of chosen.rows) {
      let x = zone.x + row.width;
      for (const s of fillRow(zone.width - row.width, row.height).items) { place(s, x, y, false); x += s.w; }
      y += row.height + aisle;
    }
    for (const row of chosen.free.rows) {
      let x = zone.x;
      for (const s of row.items) { place(s, x, y, false); x += s.w; }
      y += row.height + aisle;
      if (nextGroup > placedGroups && spare <= 0) break;
    }
  }
  const proposals = new Map<string, { width: number; depth: number; count: number; smaller: boolean }>();
  for (const p of placements.filter(p => !p.fixedId)) {
    const key = `${p.tableWidth}x${p.tableDepth}`, entry = proposals.get(key);
    if (entry) entry.count++; else proposals.set(key, { width: p.tableWidth, depth: p.tableDepth, count: 1, smaller: p.smaller });
  }
  const newTables = placements.filter(p => !p.fixedId).length, roomArea = rw * rd / 10000, usableArea = zone.width * zone.depth / 10000;
  return { mode: 'metric-simulation' as const, model: 'preserved-benches-row-search-v2', options: input,
    roomArea, usableArea, reservedArea: Number((roomArea - usableArea).toFixed(4)), workZone: meters(zone),
    maximumGroups, placedGroups, unplacedGroups: input.groupCount - placedGroups, groupsPerTable: active[0].slots,
    fixedTableCount: count, fixedFurnitureFits: chosen !== null, currentTables: count + replaceableIds.length,
    proposedTables: placements.length, newTables, replacedRoundTables: Math.min(replaceableIds.length, newTables),
    additionalTablesNeeded: Math.max(0, newTables - replaceableIds.length), unusedRoundTables: Math.max(0, replaceableIds.length - newTables),
    spareShortfall: Math.max(0, input.spareGroups - (maximumGroups - placedGroups)), tableProposals: [...proposals.values()], placements };
}
