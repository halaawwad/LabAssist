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

export function nextApprovedTableGeometry(tables:{id:string;geometry:TableGeometry}[],shape:'RECT'|'ROUND'):TableGeometry {
  const w=shape==='ROUND'?122:140,h=shape==='ROUND'?122:70;
  for(let cy=945-h/2;cy>=105+h/2;cy-=14) for(let cx=105+w/2;cx+w/2<=1570;cx+=14) {
    const g={cx,cy,w,h,metricRoom:true};
    try{validateManualPlacement(tables,g);return g}catch{/* Try the next location; never reduce clearance. */}
  }
  throw Error('No available space in the workshop');
}
