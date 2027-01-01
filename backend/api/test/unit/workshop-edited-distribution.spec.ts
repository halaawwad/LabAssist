import {semesterPlan,type PlanningTable} from '../../src/workshop-tables/semester-plan';
import {editedDistribution} from '../../src/workshop-tables/edited-distribution';
const inventory:PlanningTable[]=[{id:'R1',shape:'RECT',capacity:1,geometry:{cx:300,cy:200,w:140,h:70},occupants:['p1']},{id:'R2',shape:'RECT',capacity:1,geometry:{cx:1100,cy:200,w:140,h:70},occupants:[]}];
const groups=[{id:'p1',name:'First',tableId:'R1',revision:3},{id:'p2',name:'Second',tableId:null,revision:-1}];
const options={termId:'t',capacity:1,spareGroups:0};
const base=()=>semesterPlan(inventory,groups,options);
const draft=()=>[...inventory.map(t=>({id:t.id,shape:t.shape,capacity:t.capacity,geometry:{...t.geometry,...(t.id==='R1'?{cx:700,cy:490}:{})}})),{id:'T-draft-12345678-1234-1234-1234-123456789012',shape:'RECT',capacity:1,geometry:{cx:1400,cy:850,w:140,h:70}}];
describe('editable suggested distribution',()=>{
 it('revalidates the final draft and keeps existing occupants while calculating new assignments',()=>{
  const before=JSON.stringify({inventory,groups}),result=editedDistribution(base(),inventory,groups,draft());
  expect(result.tables.find(t=>t.id==='R1')?.occupants).toEqual(['p1']);expect(result.assignments).toEqual([{projectId:'p2',name:'Second',tableId:'R2',expectedRevision:-1}]);expect(result.additions).toHaveLength(1);expect(result.tables[0].geometry.cx).toBe(700);expect(result.snapshot).toBe(base().snapshot);expect(JSON.stringify({inventory,groups})).toBe(before);
 });
 it('preserves occupied tables from other semesters',()=>expect(()=>editedDistribution(base(),inventory,groups,draft().filter(t=>t.id!=='R1'))).toThrow('occupied'));
 it('does not allow an empty original base table to silently disappear from an edited draft',()=>expect(()=>editedDistribution(base(),inventory,groups,draft().filter(t=>t.id!=='R2'))).toThrow('base tables'));
 it.each(['duplicate','resize','collision','unknown','capacity','wall'])('rejects %s before any database application',kind=>{
   const d=draft();if(kind==='duplicate')d.push(d[0]);if(kind==='resize')d[0].geometry.w=200;if(kind==='collision')d[0].geometry.cx=1100;if(kind==='collision')d[0].geometry.cy=200;if(kind==='unknown')d[2].id='R999';if(kind==='capacity')d[0].capacity=2;if(kind==='wall')d[0].geometry.cx=0;
   expect(()=>editedDistribution(base(),inventory,groups,d)).toThrow();
 });
 it('accounts for every unassigned group when edited tables are insufficient',()=>{
   const roster=[...groups,{id:'p3',name:'Third',tableId:null,revision:-1}];const result=editedDistribution(semesterPlan(inventory,roster,options),inventory,roster,draft().slice(0,2));expect(result.unplaced).toEqual(['p3']);expect(result.assignments.map(a=>a.projectId)).toEqual(['p2']);
 });
});
