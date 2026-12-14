import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { PinRoles, WiringFinding, WiringEvidence } from "../../../../shared/contracts/circuit-advisory";
import type { Model } from "./engine";
import type { WiringKnowledge } from "./knowledge-types";
import type { AnalysisConditions } from "./conditions";
import {buildCircuitGraph} from "./graph";
export const FUNCTIONAL_EVIDENCE:WiringEvidence[]=[{
 id:"arduino-servo-avr-1.2.2",title:"Arduino Servo 1.2.2 - AVR timer allocation and digital pulse generation",url:"https://raw.githubusercontent.com/arduino-libraries/Servo/1.2.2/src/avr/ServoTimers.h",section:"AVR timer sequence, lines 29-52; Servo.cpp attach and interrupt handlers",scope:"arduino-uno",text:"AVR Servo library uses timer interrupts and digital writes. ATmega328P uses Timer1; this conflicts with hardware PWM on D9 and D10. This rule is scoped to an explicitly selected AVR Servo 1.2.2 configuration, not all boards or software."}];
type Add=(code:string,severity:WiringFinding["severity"],parts:string[],wires:string[],pins:string[],evidence:string[],detail?:string)=>void;
export function functionalChecks(data:ArchiveData,models:Model[],k:WiringKnowledge,c:AnalysisConditions,roles:PinRoles,add:Add){
 const g=buildCircuitGraph(data,models,undefined,k);
 const spec=(id:string)=>{const p=g.parts.get(id)!;return k.componentSpecs?.find(s=>s.model===p.type&&s.modelVersion===(p.modelVersion??1));};
 const functions=(id:string,name:string)=>c.pinFunctions?.[id]?.[name];
 const inputOnly=(id:string,name:string)=>spec(id)?.capabilities?.inputOnly.includes(name)||k.facts.some(f=>f.model===g.parts.get(id)!.type&&f.quantity==="fixed_direction"&&f.direction==="input"&&f.pins.includes(name));
 const label=(id:string,name:string)=>id+":"+name;
 for(const part of data.parts){
  // Quantitative GPIO checks require BOTH a documented pin limit and explicit bounded load current.
  const load=c.loadCurrentsA?.[part.id];
  if(load)for(const terminal of g.model(part.id).pins.filter(p=>p.kind==='power'&&p.direction==='in')){
    const n=g.net(part.id,terminal.index);
    for(const peer of g.members.get(n)||[]){if(peer.partId===part.id)continue;const owner=g.parts.get(peer.partId)!;
      const limit=k.facts.find(f=>f.model===owner.type&&f.quantity==='pinout_maximum_current'&&f.pins.includes(peer.pin.name)&&typeof f.value==='number'&&['A','mA'].includes(f.unit??''));
      if(!limit||!spec(peer.partId)?.capabilities?.gpio.includes(peer.pin.name))continue;
      if(roles[peer.partId]?.[peer.pin.name]!=='output'&&!['gpio-output','pwm','software-pwm'].includes(functions(peer.partId,peer.pin.name)??''))continue;
      const amps=Number(limit.value)/(limit.unit==='mA'?1000:1);
      if(load.max>amps)add('GPIO_LOAD_CURRENT',load.min>amps?'error':'warning',[part.id,peer.partId],g.wireIds(n),[label(part.id,terminal.name),label(peer.partId,peer.pin.name)],limit.evidenceIds,`Declared load ${load.min}..${load.max} A; documented pinout limit ${amps} A. Operating condition: ${load.operatingCondition}. Actual load identity/current must be verified.`);
    }
  }
  if(c.virtualProfiles){
   const outputs=part.type==='hc-sr04'?['ECHO']:['pir','ir-obstacle'].includes(part.type)?['OUT']:['flame','mq2','soil','ldr'].includes(part.type)?['DO']:[];
   const inputs=part.type==='hc-sr04'?['TRIG']:['relay','relay-2','relay-8','l298n','uln2003'].includes(part.type)?g.model(part.id).pins.filter(p=>/^(IN[0-9]*|ENA|ENB)$/.test(p.name)).map(p=>p.name):part.type==='tb6600'?['PUL+','DIR+','ENA+']:part.type==='lcd-1602'?['RS','RW','E']:[];
   for(const name of [...inputs,...outputs]){const pin=g.model(part.id).pins.find(p=>p.name===name);if(!pin)continue;const n=g.net(part.id,pin.index);for(const peer of g.members.get(n)||[]){if(peer.partId===part.id)continue;const cap=spec(peer.partId)?.capabilities;if(!cap?.gpio.includes(peer.pin.name))continue;const mode=functions(peer.partId,peer.pin.name);const isInput=roles[peer.partId]?.[peer.pin.name]==='input'||['gpio-input','adc','uart-rx'].includes(mode??'');const isOutput=roles[peer.partId]?.[peer.pin.name]==='output'||['gpio-output','pwm','software-pwm','uart-tx'].includes(mode??'');if(inputs.includes(name)&&isInput||outputs.includes(name)&&isOutput)add('FUNCTION_DIRECTION','error',[part.id,peer.partId],g.wireIds(n),[label(part.id,name),label(peer.partId,peer.pin.name)],['catalog-connectors',...(spec(part.id)?.evidenceIds||[])],'Declared virtual signal direction conflicts with controller mode; physical module variant still requires confirmation.');}}
  }
  // Named analog terminals / divider intent. No voltage or calibration rating is inferred.
  const analogNames=part.type==='potentiometer'?['WIPER']:part.type==='ldr-bare'?['P2']:['flame','mq2','soil','ldr'].includes(part.type)?['AO']:part.type==='water-level'?['SIG']:[];
  if(c.virtualProfiles)for(const name of analogNames){const pin=g.model(part.id).pins.find(p=>p.name===name);if(!pin)continue;const n=g.net(part.id,pin.index);for(const peer of g.members.get(n)||[]){const cap=spec(peer.partId)?.capabilities;if(peer.partId!==part.id&&cap?.gpio.includes(peer.pin.name)&&!cap.adc.includes(peer.pin.name))add('FUNCTION_ADC','error',[part.id,peer.partId],g.wireIds(n),[label(part.id,name),label(peer.partId,peer.pin.name)],['arduino-analog',...(spec(part.id)?.evidenceIds||[])],peer.pin.name);}}
  if(part.type==='stepper')for(const pin of g.model(part.id).pins.filter(p=>p.kind==='motor')){const n=g.net(part.id,pin.index);const gpio=(g.members.get(n)||[]).find(x=>spec(x.partId)?.capabilities?.gpio.includes(x.pin.name));if(gpio)add('STEPPER_DRIVER','warning',[part.id,gpio.partId],g.wireIds(n),[label(part.id,pin.name),label(gpio.partId,gpio.pin.name)],['uln2003-chip','uno-io'],'Coil current, flyback protection and a suitable driver must be documented; GPIO drive is not validated.');}

  if(['seven-seg','led-rgb'].includes(part.type))for(const pin of g.model(part.id).pins.filter(p=>!['COM','COM2','COMMON'].includes(p.name))){const n=g.net(part.id,pin.index);const gpio=(g.members.get(n)||[]).find(x=>spec(x.partId)?.capabilities?.gpio.includes(x.pin.name));if(gpio)add('LED_BRANCH','warning',[part.id,gpio.partId],g.wireIds(n),[label(part.id,pin.name),label(gpio.partId,gpio.pin.name)],['led-series','uno-io'],'No series limiting component between this LED segment and GPIO; common polarity/current model remains unverified.');}
  if(["sg90","mg995"].includes(part.type)){
   const signal=g.model(part.id).pins.find(p=>p.name==="SIGNAL");if(!signal)continue;
   const n=g.net(part.id,signal.index),members=g.members.get(n)||[];
   const peers=members.filter(x=>x.partId!==part.id);
   for(const peer of peers){
    const controller=g.parts.get(peer.partId)!,cap=spec(peer.partId)?.capabilities,fn=functions(peer.partId,peer.pin.name);
    const ids=[part.id,peer.partId],pins=[label(part.id,signal.name),label(peer.partId,peer.pin.name)];
    if(peer.pin.kind==="power"||peer.pin.kind==="ground")add("SIGNAL_CONSTANT","error",ids,g.wireIds(n),pins,["sg90-maker","net-rules"],peer.pin.name);
    else if(inputOnly(peer.partId,peer.pin.name)||roles[peer.partId]?.[peer.pin.name]==="input"||fn==="gpio-input"||fn==="adc")add("FUNCTION_DIRECTION","error",ids,g.wireIds(n),pins,spec(peer.partId)?.evidenceIds||["net-rules"],peer.pin.name);
    else if(cap?.gpio.includes(peer.pin.name)){
      if(fn && !["servo-control","software-pwm"].includes(fn))add("SIGNAL_MODE","error",ids,g.wireIds(n),pins,[cap.evidence],fn);
      else if(!fn)add("SIGNAL_CONFIGURATION","information",ids,g.wireIds(n),pins,[cap.evidence],"servo-control");
    }
    // No hardware-PWM requirement is imposed on a servo signal.
   }
  }
  if(part.type==="lm35"){
   const out=g.model(part.id).pins.find(p=>p.name==="OUT");if(out){const n=g.net(part.id,out.index);
    for(const peer of g.members.get(n)||[]){if(peer.partId===part.id)continue;const cap=spec(peer.partId)?.capabilities,fn=functions(peer.partId,peer.pin.name);
     if(cap && (cap.gpio.includes(peer.pin.name)||cap.inputOnly.includes(peer.pin.name)) && (!cap.adc.includes(peer.pin.name)||fn&&fn!=="adc"))add("FUNCTION_ADC","error",[part.id,peer.partId],g.wireIds(n),[label(part.id,out.name),label(peer.partId,peer.pin.name)],["lm35-supply",cap.evidence],peer.pin.name);
    }
   }
  }
  if(["dht11","dht22"].includes(part.type)){
   const pin=g.model(part.id).pins.find(p=>p.name==="DATA");if(pin){const n=g.net(part.id,pin.index);for(const peer of g.members.get(n)||[]){if(peer.partId===part.id)continue;
    if(inputOnly(peer.partId,peer.pin.name))add("FUNCTION_BIDIRECTIONAL","error",[part.id,peer.partId],g.wireIds(n),[label(part.id,pin.name),label(peer.partId,peer.pin.name)],["adafruit-dht",...(spec(peer.partId)?.evidenceIds||[])],peer.pin.name);
   }}
  }
  if(["arduino-uno","arduino-nano"].includes(part.type) && c.firmwareLibraries?.[part.id]?.includes("arduino-servo-avr-1.2.2")){
   for(const pin of g.model(part.id).pins.filter(p=>["D9","D10"].includes(p.name)&&functions(part.id,p.name)==="pwm")){
    const n=g.net(part.id,pin.index);if(g.wireIds(n).length)add("TIMER_CONFLICT","error",[part.id],g.wireIds(n),[label(part.id,pin.name)],["arduino-servo-avr-1.2.2"],pin.name);
   }
  }
 }
}
