import type { semesterPlan, PlanningTable, PlanningGroup } from './semester-plan';
import { validateManualPlacement } from './manual-placement';

export function editedDistribution(base:ReturnType<typeof semesterPlan>, inventory:PlanningTable[], groups:PlanningGroup[], edits:Omit<PlanningTable,'occupants'>[]) {
  if(new Set(edits.map(t=>t.id)).size!==edits.length) throw Error('Duplicate table identifiers.');
  const original=new Map(inventory.map(t=>[t.id,t]));
  const knownNew=new Set(base.additions.map(t=>t.id));
  const working:PlanningTable[]=edits.map(t=>{
    const old=original.get(t.id),g=t.geometry;
    if(!old&&!knownNew.has(t.id)&&!/^T-draft-[0-9a-f-]{36}$/i.test(t.id)) throw Error('Unknown table identifier.');
    if(old&&(t.shape!==old.shape||t.capacity!==old.capacity)) throw Error('Existing table shape and capacity must remain unchanged.');
    const size=old?.geometry||(t.shape==='ROUND'?{w:122,h:122}:{w:140,h:70});
    if(!((g.w===size.w&&g.h===size.h)||(g.w===size.h&&g.h===size.w))) throw Error('Existing tables cannot be resized.');
    return {...t,geometry:{...g},occupants:[...(old?.occupants||[])]};
  });
  for(const old of inventory) if(old.occupants.length&&!working.some(t=>t.id===old.id)) throw Error('An occupied table cannot be removed.');
  for(const id of base.baseTableIds) if(!working.some(t=>t.id===id)) throw Error('Original workshop base tables must remain in the distribution.');
  for(const t of working) {
    const old=original.get(t.id)?.geometry,g=t.geometry;
    if(!old||g.cx!==old.cx||g.cy!==old.cy||g.w!==old.w||g.h!==old.h) validateManualPlacement(working,g,t.id);
  }
  const assignments:typeof base.assignments=[],unplaced:string[]=[];
  for(const group of [...groups].sort((a,b)=>a.id.localeCompare(b.id)).filter(g=>!g.tableId)) {
    const table=working.find(t=>t.occupants.length<t.capacity);
    if(!table){unplaced.push(group.id);continue;}
    table.occupants.push(group.id);assignments.push({projectId:group.id,name:group.name,tableId:table.id,expectedRevision:group.revision});
  }
  const additions=working.filter(t=>!original.has(t.id)),removals=inventory.filter(t=>!working.some(w=>w.id===t.id)).map(t=>t.id);
  const spare=working.reduce((n,t)=>n+t.capacity-t.occupants.length,0);
  return {...base,tables:working,assignments,unplaced,additions,removals,proposedTableCount:working.length,proposedCapacity:working.reduce((n,t)=>n+t.capacity,0),spareGroups:spare,spareShortfall:Math.max(0,base.options.spareGroups-spare)};
}
