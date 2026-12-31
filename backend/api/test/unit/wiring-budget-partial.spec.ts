import {analyzeCircuit} from '../../src/circuit-advisory/engine';
import {DEFAULT_KNOWLEDGE} from '../../src/circuit-advisory/knowledge-data';
import {models,part,wire} from './advisory-fixtures';
const parts=[part('s','power-source',{voltage:5}),part('pump','water-pump'),part('unknown','sg90')];
const wires=[wire(parts,'s','PLUS','pump','PLUS'),wire(parts,'s','MINUS','pump','MINUS')];
const run=(data:any,c:any)=>analyzeCircuit(data,models,'en',{},'',false,DEFAULT_KNOWLEDGE,{virtualProfiles:true,...c});
const load={min:.6,max:.7,operatingCondition:'Synthetic declared load at selected supply; not a manufacturer rating'};
it('includes a declared two-terminal pump load with its real return in the legacy current-budget calculation',()=>{
 const r=run({parts:parts.slice(0,2),wires},{sourceLimitsA:{s:.5},loadCurrentsA:{pump:load}});
 expect(r.findings.some(f=>f.code==='POWER_BUDGET'&&f.severity==='error'&&f.reason.includes('0.6'))).toBe(true);
});
it.each(['interval','envelope'])('an additional unknown load cannot erase a proven known-load overload: %s',(mode)=>{
 const data={parts,wires:[...wires,wire(parts,'s','PLUS','unknown','VCC'),wire(parts,'s','MINUS','unknown','GND')]};
 const c=mode==='interval'?{sourceLimitsA:{s:.5},loadCurrentsA:{pump:load}}:{sourceCapacitiesA:{s:{continuous:.5}},currentProfilesA:{pump:{state:'continuous',continuous:{min:.6,max:.7},operatingCondition:load.operatingCondition}}};
 const r=run(data,c);expect(r.findings.some(f=>f.code==='POWER_BUDGET'&&f.severity==='error')).toBe(true);
 expect(r.findings.some(f=>f.code==='POWER_BUDGET'&&f.reason.includes('unknown'))).toBe(true);
});
it('does not count an unreturned load as proven supplied current',()=>{
 const r=run({parts:parts.slice(0,2),wires:wires.slice(0,1)},{sourceLimitsA:{s:.5},loadCurrentsA:{pump:load}});
 expect(r.findings.some(f=>f.code==='POWER_BUDGET'&&f.severity==='error')).toBe(false);
});
