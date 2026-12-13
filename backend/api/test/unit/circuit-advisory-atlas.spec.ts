import {analyzeCircuit} from '../../src/circuit-advisory/engine';
import {DEFAULT_KNOWLEDGE} from '../../src/circuit-advisory/knowledge-data';
import fixtures from '../../../../frontend/student/src/test/fixtures/wiring-atlas-remediation.json';
import catalog from '../../../../mobile/assets/data/hardware.json';
const models=catalog.models.map((m:any)=>({id:m.id,version:1,definition:m,pins:m.pins.map((p:any,index:number)=>({index,name:p.name,kind:p.kind,direction:p.dir}))}));
// Original explicit, unblocked oracles; unresolved cases are not relabeled as passed.
for(const c of fixtures.filter(c=>!c.blockReason))it(c.id+' original explicit atlas oracle',()=>{
 const r=analyzeCircuit(c.data as any,models as any,'en',{},'',false,DEFAULT_KNOWLEDGE,c.conditions as any);
 const f=r.findings,codes=f.flatMap(x=>[x.code,...(x.relatedConsequences??[]).map(x=>x.code)]),check=c.checks as any;
 if(check.codes?.length)expect(check.requireAllCodes?check.codes.every((x:string)=>codes.includes(x)):check.codes.some((x:string)=>codes.includes(x))).toBe(true);
 if(check.codes?.length&&check.severity)expect(f.some(x=>x.severity===check.severity&&[x.code,...(x.relatedConsequences??[]).map(x=>x.code)].some(y=>check.codes.includes(y)))).toBe(true);
 if(check.noErrors)expect(f.filter(x=>x.severity==='error')).toEqual([]);
 for(const value of check.contains??[])expect(JSON.stringify(f)).toContain(value);
});
