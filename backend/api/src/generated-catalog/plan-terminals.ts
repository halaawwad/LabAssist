import { anchoredOffset, rotationXYZ } from './assembly-transforms';
import type { EngineeringModel } from './engineering-model';
import { footprintFitsBoard } from './footprint';
type V = [number,number,number];
type M = [V,V,V];
const identity: M = [[1,0,0],[0,1,0],[0,0,1]];
const mul = (a:M,b:M):M => a.map(row => [0,1,2].map(j => row.reduce((sum,v,k) => sum+v*b[k]![j]!,0)) as V) as M;
const transpose = (a:M):M => [0,1,2].map(i=>[a[0][i]!,a[1][i]!,a[2][i]!] as V) as M;
const apply = (m:M,v:V):V => m.map(row=>row[0]*v[0]+row[1]*v[1]+row[2]*v[2]) as V;
const add = (a:V,b:V):V => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub = (a:V,b:V):V => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const vec = (v:{x:number;y:number;z:number}):V => [v.x,v.y,v.z];
const rotation = rotationXYZ;
/** Transform only explicitly linked terminals. A repeat has no documented identity mapping. */
/** With deferred, containment failures are recorded for the final strict validation and processing continues. */
export function transformPlanTerminals(model: EngineeringModel, resolved?: {p:V;r:M}[], deferred?: string[]): string | null {
  const contain = (message: string) => { if (!deferred) return message; if (!deferred.includes(message)) deferred.push(message); return null; };
  const plan=model.buildPlan!;
  const frames:{p:V;r:M;originalP:V;originalR:M}[]=[];
  for (const op of plan) {
    const part=[...model.bodies,...model.features].find(p=>p.id===op.partId);
    if (!part) return 'Build plan refers to a missing part';
    const originalP=vec(part.positionMm), originalR=rotation(vec(part.rotationDeg));
    const parent=op.parent === undefined ? {p:[0,0,0] as V,r:identity} : frames[op.parent]!;
    let local=op.position;
    if(op.anchor) {
      const parentOp=plan[op.parent!]!, parentPart=[...model.bodies,...model.features].find(p=>p.id===parentOp.partId);
      if(!parentPart) return 'Anchor parent geometry is missing';
      if(op.anchor.endsWith('Edge') && 'outlineMm' in parentPart && parentPart.shape==='extrusion')return 'Polygon edge attachment requires an explicit segment';
      const [x,y,z]=local??[0,0,0];
      if((op.anchor==='top'||op.anchor==='bottom') && 'outlineMm' in parentPart && parentPart.material.kind==='pcb' && parentPart.shape==='extrusion') {
        let inside=false; const poly=parentPart.outlineMm;
        for(let i=0,j=poly.length-1;i<poly.length;j=i++) {const a=poly[i]!,b=poly[j]!;const cross=(x-a.x)*(b.z-a.z)-(z-a.z)*(b.x-a.x);if(Math.abs(cross)<1e-8&&x>=Math.min(a.x,b.x)-1e-8&&x<=Math.max(a.x,b.x)+1e-8&&z>=Math.min(a.z,b.z)-1e-8&&z<=Math.max(a.z,b.z)+1e-8){inside=true;break;}if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)inside=!inside;}
        if(!inside){ const e=contain('Attachment point outside PCB polygon'); if(e) return e; }
      }
      if((op.anchor==='top'||op.anchor==='bottom') && 'outlineMm' in parentPart && parentPart.material.kind==='pcb' && parentPart.shape!=='extrusion' && (Math.abs(x)>parentPart.sizeMm.width/2 || Math.abs(z)>parentPart.sizeMm.depth/2)){ const e=contain('Attachment point outside PCB'); if(e) return e; }
      const rot=rotation(op.rotation??vec(part.rotationDeg)), half=[part.sizeMm.width/2,part.sizeMm.height/2,part.sizeMm.depth/2];
      if((op.anchor==='top'||op.anchor==='bottom') && 'outlineMm' in parentPart && parentPart.material.kind==='pcb') {
        for(let copy=0;copy<(op.count??1);copy++) {
          const step=op.step??[0,0,0];
          if(!footprintFitsBoard(parentPart,part,rot,[x+step[0]*copy,y+step[1]*copy,z+step[2]*copy])) { const e=contain(`Component footprint extends outside PCB: ${op.partId}`); if(e) return 'Component footprint extends outside PCB'; break; }
        }
      }
      local=anchoredOffset(op.anchor,parentPart.sizeMm,part.sizeMm,op.rotation??vec(part.rotationDeg),[x,y,z]);
    }
    const p=local ? add(parent.p,apply(parent.r,local)) : originalP;
    const r=op.anchor ? mul(parent.r,rotation(op.rotation??vec(part.rotationDeg))) : op.rotation ? mul(parent.r,rotation(op.rotation)) : originalR;
    frames.push({p,r,originalP,originalR});
    resolved?.push({p,r});
  }
  for (const terminal of model.terminals) {
    const index=plan.findIndex(op=>op.partId===terminal.featureId);
    if (index<0) continue;
    const frame=frames[index]!, before=vec(terminal.positionMm);
    let ancestor=index;
    while (ancestor>=0) {
      const op=plan[ancestor]!;
      if ((op.count??1)>1) {
        // A terminal on a repeated part is identified only when its stated position is exactly one
        // copy (base + step × k, within 0.3 mm); otherwise which copy carries it is ambiguous.
        const step=op.step??[0,0,0], offset=sub(before,frame.originalP);
        const copies=ancestor===index ? Array.from({length:op.count!},(_,k)=>k).filter(k=>Math.hypot(...offset.map((v,i)=>v-step[i]!*k))<=0.3) : [];
        if (copies.length!==1) return 'Repeated terminal-linked parts need explicit terminal identities';
      }
      ancestor=op.parent??-1;
    }
    const after=add(frame.p,apply(frame.r,apply(transpose(frame.originalR),sub(before,frame.originalP))));
    const axes:Record<string,V>={'+x':[1,0,0],'-x':[-1,0,0],'+y':[0,1,0],'-y':[0,-1,0],'+z':[0,0,1],'-z':[0,0,-1]};
    const direction=apply(frame.r,apply(transpose(frame.originalR),axes[terminal.exit]!));
    const axis=direction.reduce((best,value,i)=>Math.abs(value)>Math.abs(direction[best]!)?i:best,0);
    const exit=`${direction[axis]!>=0?'+':'-'}${['x','y','z'][axis]}` as typeof terminal.exit;
    (terminal as typeof terminal & {builderPositionMm:typeof terminal.positionMm}).builderPositionMm = {...terminal.positionMm};
    terminal.positionMm={x:after[0],y:after[1],z:after[2]}; terminal.exit=exit;
  }
  return null;
}
