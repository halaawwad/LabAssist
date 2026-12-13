import {solveDc,type ResistorBranch,type VoltageBoundary} from '../dc-solver';
import type {WiringKnowledge} from '../knowledge-types';
import type {ArchiveData} from '../../../../../shared/contracts/circuits';
import type {AnalysisConditions} from '../conditions';
import type {Model} from '../engine';
import type {WiringFinding} from '../../../../../shared/contracts/circuit-advisory';
import {buildCircuitGraph} from '../graph';
type Add=(code:string,severity:WiringFinding['severity'],parts:string[],wires:string[],pins:string[],evidence:string[],detail?:string)=>void;
export function learnedFactChecks(data:ArchiveData,models:Model[],k:WiringKnowledge,c:AnalysisConditions,add:Add,rails:{net:string;ref:string;value:number;partId:string;pin:number}[]=[]){
 const g=buildCircuitGraph(data,models,undefined,k);
 for(const part of data.parts)for(const f of k.facts.filter(f=>f.model===part.type&&f.modelVersion===(part.modelVersion??1)&&f.verificationStatus==='evidence_reviewed_rag_release'&&f['variant']===c.componentVariants?.[part.id])){
  const pins=f.pins.map(name=>g.model(part.id).pins.find(p=>p.name===name)).filter((p):p is Model['pins'][number]=>!!p);
  add('LEARNED_FACT','information',[part.id],[],pins.map(p=>part.id+':'+p.name),f.evidenceIds,`Approved document-derived fact ${f.quantity}: ${f.min??''}..${f.max??f.value??''} ${f.unit??''}; rating ${f.ratingKind}. Exact variant ${f['variant']}; conditions: ${(f.conditions??[]).join('; ')}. An absolute maximum is a damage/stress screen, not a recommended operating current or a safety certificate.`);
  if(f['binding']==='minimum_i2c_clock_period'&&f.quantity==='clock_cycle_period'&&f.unit==='us'&&f.min!==undefined&&f.min>0){
   const scl=g.model(part.id).pins.find(p=>p.name==='SCL');if(!scl)continue;const wires=g.wireIds(g.net(part.id,scl.index));if(!wires.length)continue;
   const range=f['controllerSupplyRangeV'] as {min:number;max:number}|undefined,temperature=f['temperatureC'],point=c.timingOperatingPoints?.[part.id],frequency=c.busFrequencyHz;
   const matches=point&&range&&typeof temperature==='number'&&point.controllerSupplyV>=range.min&&point.controllerSupplyV<=range.max&&point.temperatureC===temperature;
   const limit=1e6/f.min;const details='Reviewed source minimum clock cycle '+f.min+'us implies at most '+limit+'Hz under source conditions only. Module VCC is not assumed to equal controller VDD. '+(!matches?(point?'Declared controller operating point is outside this fact applicability; no timing-limit verdict is inferred. ':'Actual controller supply/temperature matching the source conditions is unknown. '):'Declared operating point matches the source condition envelope. ')+(frequency===undefined?'Actual bus frequency is unknown. ':'Declared clock is '+frequency+'Hz. ')+'No execution,achieved waveform,module power approval or complete circuit safety is inferred.';
   add(matches&&frequency!==undefined&&frequency>limit?'LEARNED_TIMING_LIMIT':'LEARNED_TIMING_CONDITION',matches&&frequency!==undefined&&frequency>limit?'error':'information',[part.id],wires,[part.id+':SCL'],f.evidenceIds,details);continue;
  }
  if(f['binding']==='absolute_reverse_voltage'&&f.ratingKind==='absolute_maximum'&&f.unit==='V'&&(f.max??f.value)!>0){const anode=g.model(part.id).pins.find(p=>p.name==='ANODE'),cathode=g.model(part.id).pins.find(p=>p.name==='CATHODE');if(anode&&cathode){const n=g.net(part.id,cathode.index),ref=g.net(part.id,anode.index),rail=rails.find(r=>r.net===n&&r.ref===ref);if(rail&&rail.value>(f.max??f.value)!)add('LEARNED_REVERSE_LIMIT','error',[part.id,rail.partId],[...new Set([...g.wireIds(n),...g.wireIds(ref)])],[part.id+':ANODE',part.id+':CATHODE'],f.evidenceIds,`Declared source applies ${rail.value} V reverse bias directly across this selected virtual LED; source-reviewed absolute reverse limit ${f.max??f.value} V. Source conditions apply. This is a configured stress-limit violation, not a measured breakdown voltage or calculated reverse current.`);}continue;}
  if(f['binding']!=='absolute_output_current'||f.ratingKind!=='absolute_maximum'||!['A','mA','uA'].includes(f.unit??''))continue;
  const limit=(f.max??f.value)!/(f.unit==='mA'?1000:f.unit==='uA'?1e6:1);if(!(limit>0))continue;
  const ground=g.model(part.id).pins.find(p=>p.kind==='ground');if(!ground)continue;const ref=g.net(part.id,ground.index);
  for(const pin of pins){const measured=c.measuredPinVoltagesV?.[part.id]?.[pin.name];if(measured===undefined)continue;const n=g.net(part.id,pin.index);
   const resistors:ResistorBranch[]=data.parts.filter(p=>p.type.startsWith('resistor-')&&(p.resistance??0)>0).map(p=>{const ends=g.model(p.id).pins;return{id:p.id,a:g.net(p.id,ends[0]!.index),b:g.net(p.id,ends[1]!.index),ohms:p.resistance!};});
   const boundaries:VoltageBoundary[]=rails.filter(r=>r.net!==r.ref).map(r=>({id:'rail:'+r.partId+':'+r.pin,a:r.net,b:r.ref,volts:r.value}));
   const region=new Set([n]);for(let i=0;i<=resistors.length+boundaries.length;i++)for(const e of [...resistors,...boundaries]){if(region.has(e.a))region.add(e.b);if(region.has(e.b))region.add(e.a);}
   if(!region.has(ref))continue;const loads=resistors.filter(r=>region.has(r.a)&&region.has(r.b));if(!loads.length)continue;
   const usedBoundaries=boundaries.filter(b=>region.has(b.a)&&region.has(b.b));const unique=usedBoundaries.filter((b,i,a)=>a.findIndex(x=>x.a===b.a&&x.b===b.b&&x.volts===b.volts)===i);
   const unknown=[...region].flatMap(node=>g.members.get(node)??[]).filter(x=>x.partId!==part.id&&!g.parts.get(x.partId)!.type.startsWith('resistor-')&&!g.parts.get(x.partId)!.type.startsWith('breadboard')&&x.pin.kind!=='ground'&&!unique.some(b=>b.a===g.net(x.partId,x.pin.index)||b.b===g.net(x.partId,x.pin.index))&&!c.highImpedanceInputs?.[x.partId]?.includes(x.pin.name));
   const wires=[...new Set([...region].flatMap(node=>g.wireIds(node)))];
   if(unknown.length){add('LEARNED_MODEL_GAP','information',[part.id,...new Set(unknown.map(x=>x.partId))],wires,[part.id+':'+pin.name],f.evidenceIds,'A connected active/nonlinear or unknown-impedance branch is not represented by the resistive model. No complete output-current calculation or safe result is inferred.');continue;}
   try{const result=solveDc(loads,[...unique,{id:'measured-output',a:n,b:ref,volts:measured}],ref);const demand=Math.abs(result.sourceCurrents.get('measured-output')!);if(!Number.isFinite(demand))throw Error('Nonfinite learned load');if(demand>limit)add('LEARNED_OUTPUT_LIMIT','error',[part.id,...loads.map(p=>p.id)],wires,[part.id+':'+pin.name],f.evidenceIds,`Known/measured output boundary ${measured} V with the connected resistive graph demands ${(demand*1000).toFixed(3)} mA, exceeding the documented absolute output-current limit ${(limit*1000).toFixed(3)} mA. General KCL/MNA includes series/parallel resistors and known supply boundaries. This hypothetical demand is not an achievable sensor output point; reduce loading or add a documented buffer. No thermal or transient simulation is claimed.`);}catch{add('LEARNED_MODEL_GAP','information',[part.id,...loads.map(p=>p.id)],wires,[part.id+':'+pin.name],f.evidenceIds,'The measured boundary conflicts with existing sources or the load graph is unsupported/floating. No numerical output-current conclusion is available.');}
  }
 }
}
