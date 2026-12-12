import {readFileSync} from 'fs';
import {resolve} from 'path';
import {compileAssemblyDescription} from '../../src/generated-catalog/assembly-compiler';
import {normalizeCompactComponent} from '../../src/generated-catalog/compact-component';
const raw=JSON.parse(readFileSync(resolve(__dirname,'../fixtures/live-bme280-extraction.json'),'utf8'));
const sources:any=[{index:0,kind:'pdf',url:'https://example.test/chip.pdf',title:'chip'},{index:1,kind:'pdf',url:'https://example.test/product.pdf',title:'product'}];
it('replays the exact extraction without mutating it and retains unresolved electrical mapping',()=>{
 const before=JSON.stringify(raw);const compiled=compileAssemblyDescription(raw); expect(compiled.errors).toEqual([]);
 expect(JSON.stringify(raw)).toBe(before);
 expect(compiled.description.parts[0].cutouts.every((h:any)=>h.depth===1.6)).toBe(true);
 expect(compiled.description.parts[2]).toMatchObject({pitch:2.54,rows:1,columns:7});
 expect(compiled.description.buildPlan[2].parameters).toBeUndefined();
 expect(compiled.description.buildPlan[3].position).toEqual([-5,0,0]);
 expect(compiled.description.buildPlan[4].position).toEqual([5,0,0]);
 const result=normalizeCompactComponent(raw,'Example',sources);expect(result.rejected).toEqual([]);
 expect(result.value!.engineering.bodies[0]!.cutouts).toHaveLength(4);
 expect(result.value!.engineering.terminals).toHaveLength(7);
 expect(result.value!.engineering.terminals.every(t=>t.geometryEvidence.status==='UNKNOWN' && !t.wireable)).toBe(true);
 expect(result.value!.engineering.terminals[0]).toMatchObject({kind:'power',function:'power'});
 expect(result.value!.engineering.terminals[3]).toMatchObject({kind:null,direction:'in',function:'clock'});
 expect(result.value!.engineering.dimensions.height.valueMm).toBeCloseTo(10.1);
 expect(result.value!.engineering.dimensions.pcbThickness!.valueMm).toBe(1.6);
});
it('rejects contradictory and ambiguous connector metadata without discarding it',()=>{
 const copy=structuredClone(raw);copy.buildPlan[2].parameters.pinCount=8;
 expect(compileAssemblyDescription(copy).errors.join(' ')).toContain('contact count conflicts');
 delete copy.parts[2].columns;expect(compileAssemblyDescription(copy).errors.join(' ')).toContain('ambiguous');
});
it('does not derive through-depth for unspecified or recess geometry',()=>{
 const input={parts:[{type:'pcb',size:[20,1,20],cutouts:[{kind:'recess',shape:'cylinder',diameter:2},{shape:'cylinder',diameter:2}]}],buildPlan:[{builder:'pcb',part:0}]};
 const c=compileAssemblyDescription(input);expect(c.description.parts[0].cutouts.map((x:any)=>x.depth)).toEqual([undefined,undefined]);
});
it('derives a header contact only from an explicit documented mapping',()=>{
 const copy=structuredClone(raw);copy.pins=[{number:1,name:'V',kind:'supply',function:'supply',source:1,part:2,contactIndex:0,mappingSource:1,mappingOrientation:'part-local'}];
 const r=normalizeCompactComponent(copy,'Example',sources);expect(r.value).toBeTruthy();
 const t=r.value!.engineering.terminals[0]!;
 expect(t.featureId).toBe('feature-1');expect(t.positionMm.x).toBeCloseTo(-7.62);expect(t.positionMm.z).toBeCloseTo(5);expect(t.wireable).toBe(true);
 delete copy.pins[0].mappingSource;
 expect(normalizeCompactComponent(copy,'Example',sources).value!.engineering.terminals[0]!.geometryEvidence.status).toBe('UNKNOWN');
});
it('resolves a rotated parent while preserving a documented world position',()=>{
 const input={parts:[{type:'pcb',size:[30,1,20],position:[0,0.5,0],rotation:[0,90,0],color:'black'},{type:'chip',size:[2,1,2],position:[3,1.5,0],rotation:[0,90,0]}],buildPlan:[{builder:'pcb',part:0},{builder:'chip',part:1,parent:0,anchor:'top'}]};
 const c=compileAssemblyDescription(input);expect(c.errors).toEqual([]);
 expect(c.description.buildPlan[1].position[0]).toBeCloseTo(0);expect(c.description.buildPlan[1].position[2]).toBeCloseTo(3);
});
it('maps a two-row header only when row and column are explicitly sourced',()=>{
 const copy=structuredClone(raw);copy.parts[2].rows=2;copy.parts[2].columns=3;copy.parts[2].size=[10,8.5,6];delete copy.parts[2].step;copy.buildPlan[2].parameters.pinCount=6;
 copy.pins=[{name:'V',kind:'supply',function:'supply',source:1,part:2,contactRow:1,contactColumn:2,mappingSource:1,mappingOrientation:'part-local'}];
 const result=normalizeCompactComponent(copy,'Example',sources);expect(result.value).toBeTruthy();
 const terminal=result.value!.engineering.terminals[0]!;expect(terminal.positionMm.x).toBeCloseTo(2.54);expect(terminal.positionMm.z).toBeCloseTo(6.27);expect(terminal.wireable).toBe(true);
});
it('builds a canonical plan from explicit part hints without another provider call',()=>{
 const description={parts:[{type:'pcb',builderHint:'pcb',size:[20,1,15],position:[0,.5,0],color:'black'}, {type:'chip',builderHint:'chip',parentPart:0,anchor:'top',size:[3,1,3],position:[3,1.5,0]}],size:[20,4,15],pins:[]};
 const compiled=compileAssemblyDescription(description);expect(compiled.errors).toEqual([]);
 expect(compiled.description.buildPlan).toMatchObject([{builder:'pcb',part:0},{builder:'chip',part:1,parent:0,anchor:'top',position:[3,0,0]}]);
 expect(normalizeCompactComponent(description,'Example',sources).value?.engineering.buildPlan).toHaveLength(2);
});
it('uses a documented JST pitch for physical contacts and rejects an impossible fit',()=>{
 const copy=structuredClone(raw);copy.parts[3].color='white';copy.buildPlan[3].parameters.pitchMm=1;
 copy.pins=[{name:'P',kind:'supply',function:'power',source:1,part:3,contactIndex:1,mappingSource:1,mappingOrientation:'part-local',terminalType:'connector-contact'}];
 const r=normalizeCompactComponent(copy,'Example',sources);expect(r.value).toBeTruthy();
 expect(r.value!.engineering.terminals[0]!.positionMm.x).toBeCloseTo(-5.5);
 copy.buildPlan[3].parameters.pitchMm=3;expect(compileAssemblyDescription(copy).errors.join(' ')).toContain('pitch exceeds');
});
it('compiles known nested rotated anchor frames to distinct world positions',()=>{
 const input={size:[40,12,30],parts:[{type:'pcb',size:[40,2,30],position:[0,1,0],rotation:[0,90,0],color:'black'},{type:'box',size:[10,2,8],position:[4,3,0],rotation:[0,90,0]},{type:'box',size:[2,2,2],position:[4,5,2],rotation:[0,90,0]}],buildPlan:[{builder:'pcb',part:0},{builder:'box',part:1,parent:0,anchor:'top'},{builder:'box',part:2,parent:1,anchor:'top'}]};
 const c=compileAssemblyDescription(input);expect(c.errors).toEqual([]);
 expect(c.description.buildPlan[2].position[0]).toBeCloseTo(-2);expect(c.description.buildPlan[2].position[1]).toBeCloseTo(0);expect(c.description.buildPlan[2].position[2]).toBeCloseTo(0);
});
it.each(['dip','soic','qfp','qfn','lga'])('derives only an explicitly sourced physical %s package contact',template=>{
 const q=['qfp','qfn','lga'].includes(template), count=8;
 const part={type:'chip',size:[8,2,8],position:[0,2.6,0],color:'black'};
 const input:any={size:[20,8,20],parts:[{type:'pcb',size:[20,1.6,20],position:[0,.8,0],color:'black'},part],buildPlan:[{builder:'pcb',part:0},{builder:'chip',part:1,parent:0,anchor:'top',template,parameters:{pinCount:count,pitchMm:q?.5:1}}],pins:[{id:'terminal-a',name:'VCC',kind:'power',function:'supply',source:1,part:1,contactIndex:0,mappingSource:1,mappingOrientation:'part-local'}]};
 const result=normalizeCompactComponent(input,'Example',sources);expect(result.value).toBeTruthy();expect(result.value!.engineering.terminals[0]).toMatchObject({id:'terminal-a',featureId:'feature-0',wireable:true});
 delete input.pins[0].mappingSource;
 expect(normalizeCompactComponent(input,'Example',sources).value!.engineering.terminals[0]!.geometryEvidence.status).toBe('UNKNOWN');
});
it('compiles a non-rectangular board with a separately placed connector',()=>{
 const input={size:[20,5,20],parts:[{type:'pcb',size:[20,1,20],position:[0,.5,0],color:'black',outline:[[-10,-10],[10,-10],[10,5],[0,10],[-10,5]]},{type:'femaleHeader',size:[5,2,2],position:[0,2,0],rows:1,columns:2,pitch:2.54}],buildPlan:[{builder:'pcb',part:0},{builder:'femaleHeader',part:1,parent:0,anchor:'top'}],pins:[]};
 const r=normalizeCompactComponent(input,'Example',sources);expect(r.value).toBeTruthy();expect(r.value!.engineering.bodies[0]!.outlineMm).toHaveLength(5);
});
it('compiles a representative development board with two header rows and USB',()=>{
 const raw:any={size:[50,12,30],parts:[{type:'pcb',size:[50,1.6,30],position:[0,.8,0],color:'blue'},
  {type:'maleHeader',size:[20,3,3],position:[0,3.1,-11],rows:1,columns:8,pitch:2.54},
  {type:'femaleHeader',size:[20,3,3],position:[0,3.1,11],rows:1,columns:8,pitch:2.54},
  {type:'box',size:[7,3,6],position:[-19,3.1,0]},
  {type:'chip',size:[6,1,6],position:[0,2.1,0]},
  {type:'resistor',size:[2,.6,1],position:[7,1.9,0]}],
  buildPlan:[{builder:'pcb',part:0},{builder:'maleHeader',part:1,parent:0,anchor:'top'},{builder:'femaleHeader',part:2,parent:0,anchor:'top'},
  {builder:'box',part:3,parent:0,anchor:'top',template:'usb',parameters:{pinCount:4,pitchMm:.5}},
  {builder:'chip',part:4,parent:0,anchor:'top',template:'qfn',parameters:{pinCount:16,pitchMm:.5}},
  {builder:'smd',part:5,parent:0,anchor:'top',template:'smd-resistor'}],pins:[]};
 const r=normalizeCompactComponent(raw,'Example',sources);expect(r.value).toBeTruthy();
 expect(r.value!.engineering.buildPlan!.map(o=>o.builder)).toEqual(['pcb','maleHeader','femaleHeader','box','chip','smd']);
});

it('preserves an evidenced rounded rectangular board outline and its holes',()=>{
 const input:any={size:[20,4,10],parts:[{type:'pcb',shape:'box',size:[20,1,10],position:[0,.5,0],color:'black',radius:1,outline:[[-10,-5],[10,-5],[10,5],[-10,5]],cutouts:[{kind:'hole',shape:'cylinder',position:[-7,0,0],diameter:1}]},{type:'chip',size:[2,1,2],position:[0,1.5,0]}],buildPlan:[{builder:'pcb',part:0},{builder:'chip',part:1,parent:0,anchor:'top'}],pins:[]};
 const body=normalizeCompactComponent(input,'Fixture',sources).value!.engineering.bodies[0]!;
 expect(body.shape).toBe('rounded-box');expect(body.cornerRadiusMm).toBe(1);expect(body.outlineMm).toEqual([]);expect(body.cutouts).toHaveLength(1);
 delete input.parts[0].radius;
 expect(normalizeCompactComponent(input,'Fixture',sources).value!.engineering.bodies[0]!.shape).toBe('extrusion');
});
