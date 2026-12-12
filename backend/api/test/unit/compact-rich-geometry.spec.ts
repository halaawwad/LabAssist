import {readFileSync} from 'fs';
import {resolve} from 'path';
import {compactComponentSchema, normalizeCompactComponent} from '../../src/generated-catalog/compact-component';
import {geminiSchemaIssues} from '../../src/suggest/gemini-request';
const raw=JSON.parse(readFileSync(resolve(__dirname,'../fixtures/compact-rich-geometry.json'),'utf8').replace(/^\uFEFF/,''));
const source:any=[{index:0,url:'https://example.test/spec.pdf',title:'Spec',kind:'pdf',tier:'manufacturer'}];
it('preserves extracted construction details while keeping unsupported electrical claims unknown',()=>{
 const result=normalizeCompactComponent(raw,'Example module',source).value!;
 const model=result.engineering;
 expect(geminiSchemaIssues(compactComponentSchema)).toEqual([]);
 expect(model.bodies[0]).toMatchObject({shape:'rounded-box',cornerRadiusMm:2,material:{kind:'pcb',color:'#008000'},cutouts:[{kind:'hole',sizeMm:{width:3,height:2,depth:3},positionMm:{x:-18,y:0,z:-11}}]});
 expect(model.features[0]).toMatchObject({kind:'ic',rotationDeg:{y:45},label:'U1'});
 expect(model.features[1]).toMatchObject({kind:'cable',material:{kind:'rubber'},pathMm:[{x:0,y:0,z:0},{x:5,y:4,z:0},{x:10,y:0,z:0}]});
 expect(model.features[2]).toMatchObject({repeat:{count:3,stepMm:{x:3,y:0,z:0}}});
 expect(model.features[3]).toMatchObject({kind:'socket',array:{rows:2,columns:3,pitchMm:2.54}});
 expect(model.markings).toEqual(expect.arrayContaining([expect.objectContaining({text:'REV A',surface:'top',heightMm:1.2})]));
 expect(model.terminals[0]).toMatchObject({name:'SIG',kind:'digital',sizeMm:{width:0.6,height:3,depth:0.6},featureId:'pin-geometry-0'});
 expect(model.terminals[1]).toMatchObject({kind:null,function:null,wireable:false});
 expect(model.features.find(f=>f.id==='pin-geometry-0')).toBeDefined();
});
it('keeps useful detail when optional sizes and metadata are absent',()=>{
 const result=normalizeCompactComponent({size:[20,5,10],parts:[{type:'body',size:[20,5,10]},{type:'button',position:[0,5,0]}]},'Simple',[]);
 expect(result.value?.engineering.features[0]).toMatchObject({kind:'button',sizeMm:{width:4,height:2,depth:4}});
});
it('preserves a supported package template and rejects contacts the renderer cannot construct',()=>{
 const fixture = {size:[20,5,10],parts:[{type:'pcb',size:[20,1.6,10],position:[0,0.8,0]},{type:'chip',size:[8,2,8],position:[0,2.6,0],metalness:0.2,roughness:0.45}],buildPlan:[{builder:'pcb',part:0},{builder:'chip',part:1,template:'qfn',parameters:{pinCount:16,pitchMm:0.5}}]};
 const model=normalizeCompactComponent(fixture,'Package',source).value?.engineering;
 expect(model?.buildPlan?.[1]).toMatchObject({template:'qfn',parameters:{pinCount:16,pitchMm:0.5}});
 expect(model?.features[0]?.material).toMatchObject({metalness:0.2,roughness:0.45});
 expect(normalizeCompactComponent({...fixture,buildPlan:[fixture.buildPlan[0],{builder:'chip',part:1,template:'qfn',parameters:{pinCount:14,pitchMm:0.5}}]},'Package',source).value).toBeNull();
 expect(normalizeCompactComponent({...fixture,buildPlan:[fixture.buildPlan[0],{builder:'chip',part:1,template:'qfn',parameters:{pinCount:16,pitchMm:4}}]},'Package',source).value).toBeNull();
});
