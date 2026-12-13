import type {ArchiveData} from "../../../../shared/contracts/circuits";
import type {WiringFinding} from "../../../../shared/contracts/circuit-advisory";
import type {Model} from "./engine";
import type {WiringKnowledge} from "./knowledge-types";
import {buildCircuitGraph} from "./graph";
/** Group by actual graph root cause, never by translated title. Independent nets remain separate. */
export function groupElectricalFindings(data:ArchiveData,models:Model[],knowledge:WiringKnowledge,input:WiringFinding[]):WiringFinding[]{
 const g=buildCircuitGraph(data,models,undefined,knowledge),out=new Map<string,WiringFinding>();
 const roots=(f:WiringFinding)=>[...new Set(f.wireIds.flatMap(id=>{const w=data.wires.find(w=>w.id===id);return w?[g.net(w.from.partId,w.from.pin)]:[]}))].sort();
 const missing=(f:WiringFinding)=>f.partIds.flatMap(id=>g.model(id).pins.filter(p=>p.kind==='ground'&&!g.wireIds(g.net(id,p.index)).length).map(p=>id+':'+p.name)).sort();
 const shorts=input.filter(f=>f.code==='SHORT_SOURCE');
 const powerRole=input.filter(f=>f.code==='GPIO_POWER');
 const functions=input.filter(f=>['FUNCTION_ADC','FUNCTION_DIRECTION','FUNCTION_BIDIRECTIONAL','BUS_CROSSED','DIRECTION'].includes(f.code));
 for(const original of input){
  const f={...original,partIds:[...original.partIds],wireIds:[...original.wireIds],pins:[...original.pins],evidenceIds:[...original.evidenceIds],corrections:[...original.corrections]};
  let cause=f.code+':'+[...f.partIds].sort().join(',')+':'+[...f.pins].sort().join(',')+':'+roots(f).join(',');
  if(f.code==='LEARNED_TIMING_LIMIT')cause='interface-timing:'+roots(f).join(',');
  if(f.code==='SHORT_SOURCE')cause='short:'+roots(f).join(',');
  if(f.code==='POLARITY'){cause='polarity:'+roots(f).join(',');const parent=shorts.find(s=>roots(s).some(n=>roots(f).includes(n)));if(parent)cause='short:'+roots(parent).join(',');}
  if(f.code==='LEARNED_REVERSE_LIMIT'){const parent=input.find(p=>p.code==='POLARITY'&&p.partIds.includes(f.partIds[0]!)&&p.wireIds.some(id=>f.wireIds.includes(id)));if(parent)cause='polarity:'+roots(parent).join(',');}
  if(f.code==='GROUND'){const absent=missing(f);cause='ground:'+(absent.length?absent.join(','):[...new Set(f.partIds.flatMap(id=>g.model(id).pins.filter(p=>p.kind==='ground').map(p=>g.net(id,p.index))))].sort().join(','));if(absent.length)f.pins=[...new Set([...absent,...f.pins])];}
  if(f.code==='SIGNAL_CONSTANT')cause='static:'+f.pins.filter(x=>/:(SIGNAL|DATA|SDA|SCL)$/.test(x)).sort().join(',')+':'+roots(f).join(',');
  if(['MODE','SUPPLY_UNKNOWN'].includes(f.code)){const parent=powerRole.find(p=>roots(p).some(n=>roots(f).includes(n))&&p.partIds.some(id=>f.partIds.includes(id)));if(parent)cause=parent.code+':'+[...parent.partIds].sort().join(',')+':'+[...parent.pins].sort().join(',')+':'+roots(parent).join(',');}
  if(['CAPABILITY',...functions.map(f=>f.code)].includes(f.code)){const parent=functions.find(p=>p.pins.some(pin=>f.pins.includes(pin))&&roots(p).some(n=>roots(f).includes(n)));if(parent)cause='function:'+parent.code+':'+[...parent.pins].sort().join(',')+':'+roots(parent).join(',');}
  f.rootCause=cause;
  const old=out.get(cause);if(!old){out.set(cause,f);continue;}
  const preferred=(f.code==='POLARITY'&&old.code==='LEARNED_REVERSE_LIMIT'||f.code==='SHORT_SOURCE'&&old.code!=='SHORT_SOURCE'||f.code==='GPIO_POWER'&&old.code!=='GPIO_POWER'||functions.some(p=>p.code===f.code)&&old.code==='CAPABILITY')?f:old,other=preferred===f?old:f;
  preferred.partIds=[...new Set([...old.partIds,...f.partIds])];preferred.wireIds=[...new Set([...old.wireIds,...f.wireIds])];preferred.pins=[...new Set([...old.pins,...f.pins])];preferred.evidenceIds=[...new Set([...old.evidenceIds,...f.evidenceIds])];
  const consequences=[...(old.relatedConsequences??[]),...(f.relatedConsequences??[]),...(other.code!==preferred.code||other.reason!==preferred.reason?[{code:other.code,title:other.title,reason:other.reason,severity:other.severity}]:[])];
  preferred.relatedConsequences=consequences.filter((v,i,a)=>a.findIndex(x=>x.code===v.code&&x.reason===v.reason)===i);preferred.rootCause=cause;out.set(cause,preferred);
 }
 return [...out.values()];
}
