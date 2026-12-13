import {greenLedDc} from './green-led-dc';
import {passiveDcChecks} from './passive-dc-checks';
import VIRTUAL_PROFILES from "./data/wiring-virtual-profiles.v9.json";
import type {ArchiveData} from "../../../../shared/contracts/circuits";
import type {WiringFinding} from "../../../../shared/contracts/circuit-advisory";
import type {Model} from "./engine";
import type {WiringKnowledge} from "./knowledge-types";
import type {AnalysisConditions} from "./conditions";
import {buildCircuitGraph} from "./graph";
import {solveDc,thevenin,solveForwardLeds,type ResistorBranch,type VoltageBoundary} from "./dc-solver";
type Add=(code:string,severity:WiringFinding['severity'],parts:string[],wires:string[],pins:string[],evidence:string[],detail?:string)=>void;
export function dcChecks(data:ArchiveData,models:Model[],k:WiringKnowledge,c:AnalysisConditions,rails:{net:string;ref:string;value:number;partId:string;pin:number}[],add:Add){
 if(!c.virtualProfiles)return;
 passiveDcChecks(data,models,k,c,rails,add);
 greenLedDc(data,models,k,rails,add);
 const g=buildCircuitGraph(data,models,undefined,k);
 const rs:ResistorBranch[]=data.parts.filter(p=>(p.type.startsWith('resistor-')||p.type==='ldr-bare')&&(p.resistance??0)>0).flatMap(p=>{const[a,b]=g.model(p.id).pins;return a&&b?[{id:p.id,a:g.net(p.id,a.index),b:g.net(p.id,b.index),ohms:p.resistance!}]:[];});
 const sources:VoltageBoundary[]=rails.filter(r=>r.net!==r.ref).map((r,i)=>({id:'s'+i,a:r.net,b:r.ref,volts:r.value}));
 const seen=new Set<string>();const unique=sources.filter(s=>{const key=[s.a,s.b,s.volts].join('|');if(seen.has(key))return false;seen.add(key);return true;});
 const allLeds=data.parts.filter(p=>p.type.startsWith('led-'));
 if(allLeds.length>1){
  const pins=allLeds.flatMap(p=>g.model(p.id).pins.map(pin=>p.id+':'+pin.name));
  const wires=data.wires.map(w=>w.id);
  try{
   if(allLeds.some(p=>p.type!=='led-red'))throw Error('Unspecified forward-drop model');
   const loads=allLeds.map(p=>{const a=g.model(p.id).pins.find(x=>x.name==='ANODE'),b=g.model(p.id).pins.find(x=>x.name==='CATHODE');if(!a||!b)throw Error('Unknown diode terminals');return{id:p.id,a:g.net(p.id,a.index),b:g.net(p.id,b.index),forwardV:VIRTUAL_PROFILES.presets.redLedFixedDrop.forwardVoltageV};});
   const solved=solveForwardLeds(rs,unique,loads);
   for(const led of allLeds){const load=loads.find(x=>x.id===led.id)!;const affected=[...new Set([...g.wireIds(load.a),...g.wireIds(load.b)])];const amps=solved.ledCurrents.get(led.id)!;const over=amps>VIRTUAL_PROFILES.presets.redLedFixedDrop.screeningCurrentA;
    add(over?'DC_LED_CURRENT':'DC_ESTIMATE',over?'error':'information',[led.id],affected,[led.id+':ANODE',led.id+':CATHODE'],['led-series','net-rules'],`Coupled fixed-drop DC: I=${(amps*1000).toFixed(2)} mA; assumed Vf=2 V per red LED; educational target20mA. Simultaneous KCL/MNA includes shared resistors and supplies; no nonlinear or thermal simulation.`);
   }
   for(const [id,amps] of solved.sourceCurrents){const rail=rails.find((r,i)=>'s'+i===id);if(!rail)continue;const demand=Math.max(0,-amps),limit=rails.filter(r=>r.net===rail.net&&r.ref===rail.ref&&r.value===rail.value).length>1?undefined:c.sourceLimitsA?.[rail.partId];add(limit!==undefined&&demand>limit?'POWER_BUDGET':'DC_SOURCE',limit!==undefined&&demand>limit?'error':'information',[rail.partId,...allLeds.map(p=>p.id)],wires,pins,['net-rules'],`Total ideal branch demand ${(demand*1000).toFixed(2)} mA; ${limit===undefined?'capacity unknown':`declared source capacity ${(limit*1000).toFixed(2)} mA`}. This is hypothetical load demand, not proof a current-limited source maintains this voltage.`);}
   for(const [id,watts] of solved.resistorPower){const rating=c.resistorPowerW?.[id];if(rating!==undefined&&watts>rating)add('RESISTOR_POWER','error',[id],wires,pins,['net-rules'],`Conditional DC ${watts.toFixed(4)} W > declared ${rating} W`);else if(rating===undefined&&watts>VIRTUAL_PROFILES.presets.resistorPowerScreeningW)add('DC_RESISTOR_RATING','warning',[id],wires,pins,['net-rules'],`Estimated resistor power ${watts.toFixed(4)} W; 0.25W educational screening only, actual rating unknown.`);}
  }catch{add('DC_UNSUPPORTED','information',allLeds.map(p=>p.id),wires,pins,['net-rules'],'Coupled fixed-drop model is incomplete, singular, non-forward, or has unspecified loads; no numerical safety conclusion.');}
  return;
 }
 for(const led of data.parts.filter(p=>p.type==='led-red')){
  const ap=g.model(led.id).pins.find(p=>p.name==='ANODE'),cp=g.model(led.id).pins.find(p=>p.name==='CATHODE');if(!ap||!cp)continue;
  const a=g.net(led.id,ap.index),b=g.net(led.id,cp.index);const boundaries=[...unique];const assumedPins:string[]=[];
  const reachable=(start:string)=>{const set=new Set([start]);for(let i=0;i<rs.length;i++)for(const r of rs){if(set.has(r.a))set.add(r.b);if(set.has(r.b))set.add(r.a);}return set;};
  const high=reachable(a),low=reachable(b);
  for(const board of data.parts.filter(p=>['arduino-uno','arduino-nano','arduino-mega','esp32','esp8266','raspberry-pi-4'].includes(p.type))){
   const rail=rails.find(r=>r.partId===board.id&&r.value===(['arduino-uno','arduino-nano','arduino-mega'].includes(board.type)?5:3.3));if(!rail)continue;
   for(const pin of g.model(board.id).pins){if(c.pinFunctions?.[board.id]?.[pin.name]!=='gpio-output')continue;
    const cap=k.componentSpecs?.find(s=>s.model===board.type)?.capabilities;if(!cap?.gpio.includes(pin.name)||cap.inputOnly.includes(pin.name))continue;const n=g.net(board.id,pin.index);const isHigh=high.has(n),isLow=low.has(n);if(isHigh===isLow)continue;
    boundaries.push({id:board.id+':'+pin.name,a:n,b:rail.ref,volts:isHigh?rail.value:0});assumedPins.push(board.id+':'+pin.name);
   }
  }
  try{
   if(data.parts.filter(p=>p.type.startsWith('led-')).length>1)throw Error('Coupled nonlinear loads require a supported multi-load model');
   const th=thevenin(rs,boundaries,a,b);const wireIds=[...new Set([a,b,...th.resistors.flatMap(r=>[r.a,r.b])].flatMap(n=>g.wireIds(n)))];
   const ids=[led.id,...th.resistors.map(r=>r.id)];const pins=[led.id+':ANODE',led.id+':CATHODE',...assumedPins];
   // Deliberate educational fixed-drop preset: 2V, target20mA. Not a universal physical LED specification.
   const vf=VIRTUAL_PROFILES.presets.redLedFixedDrop.forwardVoltageV,target=VIRTUAL_PROFILES.presets.redLedFixedDrop.screeningCurrentA;
   if(th.volts<0){add('DC_LED_POLARITY','warning',ids,wireIds,pins,['led-series'],'Virtual DC polarity: '+th.volts.toFixed(3)+' V');continue;}
   if(th.volts>vf&&th.ohms<1e-6){add('DC_LED_LIMIT','error',ids,wireIds,pins,['led-series'],'No effective series resistance; direct/bypassed/parallel current limiter. Fixed-drop model cannot bound current.');continue;}
   const current=Math.max(0,(th.volts-vf)/th.ohms);if(!Number.isFinite(current))continue;
   const detail=`Ideal conditional DC: Vth=${th.volts.toFixed(4)} V; Rth=${th.ohms.toFixed(4)} ohm; assumed LED Vf=2 V; I=${(current*1000).toFixed(2)} mA. Minimum equivalent series resistance for this 20mA educational model: ${Math.max(0,(th.volts-vf)/target).toFixed(1)} ohm. Recalculate after changing resistance and verify real ratings. Virtual target20mA; actual nonlinear LED/current-limited source behavior is not solved.`;
   add(current>target?'DC_LED_CURRENT':'DC_ESTIMATE',current>target?'error':'information',ids,wireIds,pins,['led-series','net-rules'],detail);
   if(assumedPins.length>1)add('GPIO_LED_RETURN','information',ids,wireIds,pins,['uno-io'],'Assumes the anode-side GPIO HIGH and cathode-side GPIO LOW. For ordinary Blink, use the documented GND return; alternate GPIO drive needs explicit states and source/sink budgets.');
   if(th.volts>vf&&current>0){const loaded=solveDc(th.resistors,[...th.sources,{id:'led',a,b,volts:vf}],th.ground);
    for(const r of th.resistors){const va=loaded.voltages.get(r.a),vb=loaded.voltages.get(r.b);if(va===undefined||vb===undefined)continue;const watts=(va-vb)**2/r.ohms;const rating=c.resistorPowerW?.[r.id];
     if(rating!==undefined&&watts>rating)add('RESISTOR_POWER','error',[r.id,led.id],wireIds,pins,['net-rules'],`Conditional DC ${watts.toFixed(4)} W > declared ${rating} W`);
     else if(watts>VIRTUAL_PROFILES.presets.resistorPowerScreeningW)add('DC_RESISTOR_RATING','warning',[r.id,led.id],wireIds,pins,['net-rules'],`Estimated resistor power ${watts.toFixed(4)} W; check actual rating and derating. 0.25W comparison is an educational screening threshold, not an attested physical rating.`);
    }
   }
  }catch{add('DC_UNSUPPORTED','information',[led.id],g.wireIds(a),[led.id+':ANODE',led.id+':CATHODE'],['net-rules'],'Incomplete, floating, interacting nonlinear loads or unsupported DC boundary; no numerical safety conclusion.');}
 }
}
