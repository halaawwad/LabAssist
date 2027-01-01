import { type TableGeometry } from './table-layout';

export class PlacementError extends Error {
  otherId?:string; gap?:number; requiredGap?:number; code:string;
  constructor(message:string,code:string,otherId?:string,gap?:number,requiredGap?:number){super(message);this.name='PlacementError';this.code=code;this.otherId=otherId;this.gap=gap;this.requiredGap=requiredGap}
}

type PlacementTable={id:string;geometry:TableGeometry;shape?:string};
const chairDepth=(g:TableGeometry,shape:string|undefined,axis:'x'|'y')=>shape==='ROUND'||(shape===undefined&&g.w===g.h)?35:axis==='x'?(g.h>g.w?35:0):(g.w>=g.h?35:0);
export function validateManualPlacement(tables: PlacementTable[], geometry: TableGeometry, movingId?: string, originalLayout: PlacementTable[] = [],candidateShape?:string,allowNarrowAisle=false) {
  const g=geometry;
  if(![g.cx,g.cy,g.w,g.h].every(Number.isFinite)||g.w<=0||g.h<=0) throw new PlacementError('Invalid table geometry.','GEOMETRY');
  // Existing artwork: cabinets/walls and the right-hand entrance stay clear.
  const before=originalLayout.find(t=>t.id===movingId)?.geometry;
  const shape=candidateShape||tables.find(t=>t.id===movingId)?.shape;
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
    const oldOther=originalLayout.find(t=>t.id===other.id)?.geometry;
    let requiredX=70+chairDepth(g,shape,'x')+chairDepth(other.geometry,other.shape,'x');
    let requiredY=70+chairDepth(g,shape,'y')+chairDepth(other.geometry,other.shape,'y');
    if(before&&oldOther){
      const oldX=Math.abs(before.cx-oldOther.cx)-(before.w+oldOther.w)/2,oldY=Math.abs(before.cy-oldOther.cy)-(before.h+oldOther.h)/2;
      if(oldX>=-1e-6)requiredX=Math.min(requiredX,Math.max(0,oldX));
      if(oldY>=-1e-6)requiredY=Math.min(requiredY,Math.max(0,oldY));
    }
    if(dx< -1e-6&&dy< -1e-6) throw new PlacementError('Leave chair space and a clear aisle between separate tables.','OVERLAP',other.id,Math.max(dx,dy),0);
    const horizontal=dx-requiredX>=dy-requiredY,gap=horizontal?dx:dy,required=horizontal?requiredX:requiredY;
    if(dx-requiredX< -1e-6&&dy-requiredY< -1e-6&&!clearance) clearance=new PlacementError('Leave chair space and a clear aisle between separate tables.','CLEARANCE',other.id,gap,required);
  }
  if(clearance&&!allowNarrowAisle)throw clearance;
}

export function nextApprovedTableGeometry(tables:PlacementTable[],shape:'RECT'|'ROUND'):TableGeometry {
  const w=shape==='ROUND'?122:140,h=shape==='ROUND'?122:70;
  for(let cy=945-h/2;cy>=105+h/2;cy-=14) for(let cx=105+w/2;cx+w/2<=1570;cx+=14) {
    const g={cx,cy,w,h,metricRoom:true};
    try{validateManualPlacement(tables,g,undefined,[],shape);return g}catch{/* Try the next location; never reduce clearance. */}
  }
  throw Error('No available space in the workshop');
}
