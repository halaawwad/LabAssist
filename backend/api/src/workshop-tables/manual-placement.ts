import { type TableGeometry } from './table-layout';

export function validateManualPlacement(tables: { id: string; geometry: TableGeometry }[], geometry: TableGeometry, movingId?: string) {
  const g=geometry;
  if(![g.cx,g.cy,g.w,g.h].every(Number.isFinite)||g.w<=0||g.h<=0) throw Error('Invalid table geometry.');
  // Existing artwork: cabinets/walls and the right-hand entrance stay clear.
  if(g.cx-g.w/2<105||g.cy-g.h/2<105||g.cx+g.w/2>1750-180||g.cy+g.h/2>1050-105) throw Error('Keep the table, chairs and entrance inside the usable room.');
  for(const other of tables.filter(t=>t.id!==movingId)) {
    const dx=Math.abs(g.cx-other.geometry.cx)-(g.w+other.geometry.w)/2;
    const dy=Math.abs(g.cy-other.geometry.cy)-(g.h+other.geometry.h)/2;
    if(Math.max(dx,dy)<140-1e-6) throw Error('Leave chair space and a clear aisle between separate tables.');
  }
}
