import { type TableGeometry } from './table-layout';

export class PlacementError extends Error {
  otherId?:string; gap?:number; requiredGap?:number; code:string;
  constructor(message:string,code:string,otherId?:string,gap?:number,requiredGap?:number){super(message);this.name='PlacementError';this.code=code;this.otherId=otherId;this.gap=gap;this.requiredGap=requiredGap}
}

export function validateManualPlacement(tables: { id: string; geometry: TableGeometry }[], geometry: TableGeometry, movingId?: string, originalLayout: { id:string;geometry:TableGeometry }[] = []) {
  const g=geometry;
  if(![g.cx,g.cy,g.w,g.h].every(Number.isFinite)||g.w<=0||g.h<=0) throw new PlacementError('Invalid table geometry.','GEOMETRY');
  // Existing artwork: cabinets/walls and the right-hand entrance stay clear.
  const before=originalLayout.find(t=>t.id===movingId)?.geometry;
  // Existing joined blocks are approved baseline furniture, not newly created
  // independent stations. A shrink may improve their clearance without meeting
  // the separate-station gap. Never permit a new overlap or worsen a baseline gap.
  const margins=(r:TableGeometry)=>[r.cx-r.w/2,r.cy-r.h/2,1750-r.cx-r.w/2,1050-r.cy-r.h/2];
  const limits=[105,105,180,105],oldMargins=before?margins(before):limits;
  if(margins(g).some((n,i)=>n<Math.min(limits[i],oldMargins[i])-1e-6)||margins(g).some(n=>n<0)) throw new PlacementError('Keep the table, chairs and entrance inside the usable room.','BOUNDARY');
  let clearance:PlacementError|undefined;
  for(const other of tables.filter(t=>t.id!==movingId)) {
    const dx=Math.abs(g.cx-other.geometry.cx)-(g.w+other.geometry.w)/2;
    const dy=Math.abs(g.cy-other.geometry.cy)-(g.h+other.geometry.h)/2;
    const gap=Math.max(dx,dy),oldOther=originalLayout.find(t=>t.id===other.id)?.geometry;
    const oldGap=before&&oldOther?Math.max(Math.abs(before.cx-oldOther.cx)-(before.w+oldOther.w)/2,Math.abs(before.cy-oldOther.cy)-(before.h+oldOther.h)/2):140;
    if(gap<0-1e-6) throw new PlacementError('Leave chair space and a clear aisle between separate tables.','OVERLAP',other.id,gap,Math.min(140,Math.max(0,oldGap)));
    if(gap<Math.min(140,Math.max(0,oldGap))-1e-6&&!clearance) clearance=new PlacementError('Leave chair space and a clear aisle between separate tables.','CLEARANCE',other.id,gap,Math.min(140,Math.max(0,oldGap)));
  }
  if(clearance)throw clearance;
}

export function nextApprovedTableGeometry(tables:{id:string;geometry:TableGeometry}[],shape:'RECT'|'ROUND'):TableGeometry {
  const w=shape==='ROUND'?122:140,h=shape==='ROUND'?122:70;
  for(let cy=945-h/2;cy>=105+h/2;cy-=14) for(let cx=105+w/2;cx+w/2<=1570;cx+=14) {
    const g={cx,cy,w,h,metricRoom:true};
    try{validateManualPlacement(tables,g);return g}catch{/* Try the next location; never reduce clearance. */}
  }
  throw Error('No available space in the workshop');
}
