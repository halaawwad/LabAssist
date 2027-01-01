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
    if(![g.w,g.h].every(n=>Number.isFinite(n)&&n>=35&&n<=280)) throw Error('Table dimensions must be between 0.5 and 4 metres.');
    if(t.shape==='ROUND'&&Math.abs(g.w-g.h)>1e-6) throw Error('A round table must have one equal diameter.');
    return {...t,geometry:{...g},occupants:[...(old?.occupants||[])]};
  });
  for(const old of inventory) if(old.occupants.length&&!working.some(t=>t.id===old.id)) throw Error('An occupied table cannot be removed.');
  for(const id of base.baseTableIds) if(!working.some(t=>t.id===id)) throw Error('Original workshop base tables must remain in the distribution.');
  for(const t of working) {
    const old=original.get(t.id)?.geometry,g=t.geometry;
    if(!old||g.cx!==old.cx||g.cy!==old.cy||g.w!==old.w||g.h!==old.h) {
      try{validateManualPlacement(working,g,t.id,inventory,undefined,true)}catch(error){throw Error(`Table ${t.id}: ${error instanceof Error?error.message:'Invalid position.'}`)}
    }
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
