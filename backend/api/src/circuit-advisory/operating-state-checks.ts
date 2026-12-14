import type {ArchiveData} from '../../../../shared/contracts/circuits';
import type {WiringFinding} from '../../../../shared/contracts/circuit-advisory';
import type {Model} from './engine';
import type {WiringKnowledge} from './knowledge-types';
import type {AnalysisConditions} from './conditions';
import {buildCircuitGraph} from './graph';
type Add=(code:string,severity:WiringFinding['severity'],parts:string[],wires:string[],pins:string[],evidence:string[],detail?:string)=>void;
export function operatingStateChecks(data:ArchiveData,models:Model[],k:WiringKnowledge,c:AnalysisConditions,requested:AnalysisConditions,rails:{net:string;ref:string;value:number;partId:string;pin:number}[],add:Add){
 if(!c.virtualProfiles)return;const g=buildCircuitGraph(data,models,undefined,k);
 const groundNets=new Set(rails.map(r=>r.ref));
 for(const part of data.parts){const pins=g.model(part.id).pins;
  if(['relay','relay-2','relay-8'].includes(part.type)&&part.enabled!==undefined){const contacts=pins.filter(pin=>/^COM[0-9]*$/.test(pin.name)).flatMap(common=>{const name=(part.enabled?'NO':'NC')+common.name.slice(3),contact=pins.find(pin=>pin.name===name);return contact?[{common,contact}]:[];});add('STATIC_CONTACT','information',[part.id],[...new Set(contacts.flatMap(x=>g.wireIds(g.net(part.id,x.common.index))))],contacts.flatMap(x=>[part.id+':'+x.common.name,part.id+':'+x.contact.name]),['net-rules'],`Explicit static relay state: ${contacts.map(x=>x.common.name+' to '+x.contact.name+' closed').join('; ')}. Contact and control nets remain separate in the virtual model. This does not establish coil actuation, physical isolation, contact rating, load current or suppression.`);}
  if(part.type==='lcd-1602'){const connected=(name:string)=>{const pin=pins.find(p=>p.name===name);return !!pin&&g.wireIds(g.net(part.id,pin.index)).length>0;};if(['D4','D5','D6','D7'].every(connected)&&!['D0','D1','D2','D3'].some(connected))add('LCD_MODE','information',[part.id],['D4','D5','D6','D7'].flatMap(name=>g.wireIds(g.net(part.id,pins.find(p=>p.name===name)!.index))),['D4','D5','D6','D7'].map(name=>part.id+':'+name),['net-rules'],'Upper four data lines are connected and lower four lines are unused: compatible with a correctly initialized 4-bit interface. Wiring does not prove firmware initialization, data direction, LCD timing or backlight current.');
   const rw=pins.find(p=>p.name==='RW');if(rw&&rails.some(r=>r.net===g.net(part.id,rw.index))&&!requested.interfaceModes?.[part.id])add('LCD_READ_CONDITION','warning',[part.id],g.wireIds(g.net(part.id,rw.index)),[part.id+':RW'],['net-rules'],'RW is held high: the LCD read direction is selected. Controller data pins must receive rather than actively drive during the enabled read cycle. Write intent is unknown; tie RW low for write-only operation or use correctly configured bidirectional read timing.');
  }
 }

 for(const button of data.parts.filter(p=>p.type==='push-button')){
  const pins=g.model(button.id).pins;
  for(const terminal of pins){const n=g.net(button.id,terminal.index);for(const peer of g.members.get(n)||[]){
   if(peer.partId===button.id||!k.componentSpecs?.find(s=>s.model===g.parts.get(peer.partId)?.type)?.capabilities?.gpio.includes(peer.pin.name))continue;
   if(!pins.some(other=>groundNets.has(g.net(button.id,other.index))))continue;
   const wireIds=[...new Set(pins.flatMap(pin=>g.wireIds(g.net(button.id,pin.index))))],labels=[button.id+':'+terminal.name,peer.partId+':'+peer.pin.name];
   const pullup=c.inputPullups?.[peer.partId]?.includes(peer.pin.name);
   const grounded=groundNets.has(n);
   if(grounded)add('INPUT_STATE','information',[button.id,peer.partId],wireIds,labels,['arduino-input-pullup-v18'],'Closed contact clamps the input to the established reference: LOW. Open state requires a documented pull-up or pull-down; contact bounce is not simulated.');
   else if(pullup)add('INPUT_STATE','information',[button.id,peer.partId],wireIds,labels,['arduino-input-pullup-v18'],'With the explicitly enabled internal pull-up, open contact reads HIGH and closed contact reads LOW. No numeric resistance or bounce timing is assumed.');
   else {const external=data.parts.some(p=>p.type.startsWith('resistor-')&&(p.resistance??0)>0&&g.model(p.id).pins.some(pin=>g.net(p.id,pin.index)===n)&&g.model(p.id).pins.some(pin=>rails.some(r=>[r.net,r.ref].includes(g.net(p.id,pin.index)))));
    if(!external)add('INPUT_FLOATING','warning',[button.id,peer.partId],wireIds,labels,['arduino-input-pullup-v18'],'Open switch has no established external bias. Internal pull-up state is unknown unless explicitly declared; enable the supported pull-up or add a suitable external bias. No stable HIGH/LOW is certified.');
   }
  }}
 }
 for(const part of data.parts){const states=c.driverOutputStates?.[part.id];const pins=g.model(part.id).pins;if(!states){if(['l298n','tb6600'].includes(part.type)){const outputs=pins.filter(p=>/^(OUT[1-4]|A[+-]|B[+-])$/.test(p.name));for(let i=0;i<outputs.length;i++)for(let j=i+1;j<outputs.length;j++){const a=outputs[i]!,b=outputs[j]!,n=g.net(part.id,a.index);if(n===g.net(part.id,b.index))add('DRIVER_CONDITION','warning',[part.id],g.wireIds(n),[part.id+':'+a.name,part.id+':'+b.name],['l298-static-output-v18'],'Driver outputs share a conductive net. Opposite active drive would cause a fault; output-enable and drive states are unknown, so an energized short or fault current is not asserted. Remove the bridge between outputs before normal motor operation.');}}continue;}const supply=pins.find(p=>p.name==='VS'||p.name==='VCC'),ground=pins.find(p=>p.kind==='ground');
  if(!supply||!ground||!rails.some(r=>r.net===g.net(part.id,supply.index)&&r.ref===g.net(part.id,ground.index)))continue;
  for(let i=0;i<pins.length;i++)for(let j=i+1;j<pins.length;j++){const a=pins[i]!,b=pins[j]!,sa=states[a.name],sb=states[b.name];if(!sa||!sb||sa===sb||sa==='high-impedance'||sb==='high-impedance')continue;const n=g.net(part.id,a.index);if(n===g.net(part.id,b.index))add('DRIVER_SHORT','error',[part.id],g.wireIds(n),[part.id+':'+a.name,part.id+':'+b.name],['l298-static-output-v18'],'Opposite explicitly driven output states share a conductive net while the driver supply is established. This is a conflicting drive path; fault current and thermal shutdown are not numerically simulated. Remove the short or disable the outputs.');}
 }
 const done=new Set<string>();
 for(const wire of data.wires){const a=g.parts.get(wire.from.partId)!,b=g.parts.get(wire.to.partId)!;if(a.id===b.id)continue;const ap=g.model(a.id).pins.find(p=>p.index===wire.from.pin)!,bp=g.model(b.id).pins.find(p=>p.index===wire.to.pin)!;
  const fixedRole=(part:typeof a,pin:typeof ap)=>['hc05','esp8266-module'].includes(part.type)&&['rx','tx'].includes(pin.kind)?'uart-'+pin.kind:undefined;
  const fa=c.pinFunctions?.[a.id]?.[ap.name]??fixedRole(a,ap),fb=c.pinFunctions?.[b.id]?.[bp.name]??fixedRole(b,bp);if(![fa,fb].every(x=>x?.startsWith('uart-')))continue;
  const key=[a.id,b.id].sort().join(':');if(done.has(key))continue;done.add(key);const ba=c.uartBaud?.[a.id],bb=c.uartBaud?.[b.id];if(ba===undefined||bb===undefined)add('UART_CONDITION','information',[a.id,b.id],g.wireIds(g.net(a.id,ap.index)),[a.id+':'+ap.name,b.id+':'+bp.name],['net-rules'],'UART wiring requires matching baud and frame configuration at both ends. Actual rates are unknown; no timing match or mismatch is inferred from the wires. Different actual baud or frame settings cause framing/decoding failures. Use matching supported endpoint settings; no factory baud is guessed.');if(ba!==undefined&&bb!==undefined&&ba===bb)add('UART_CONFIGURATION_MATCH','information',[a.id,b.id],g.wireIds(g.net(a.id,ap.index)),[a.id+':'+ap.name,b.id+':'+bp.name],['net-rules'],'Declared endpoint baud rates match at '+ba+' baud. This verifies the declared rate field only; frame format,actual firmware mode,logic levels and operation remain separate.');if(ba!==undefined&&bb!==undefined&&ba!==bb)add('UART_BAUD','error',[a.id,b.id],g.wireIds(g.net(a.id,ap.index)),[a.id+':'+ap.name,b.id+':'+bp.name],['net-rules'],`Declared UART baud rates differ: ${ba} versus ${bb} baud. Matching logic voltage does not establish protocol timing compatibility. Set matching rates; frame format and timing tolerance still require confirmation.`);
 }
 // Explain the boundary between observed wiring and unknown firmware without inventing a fixed GPIO role.
 for(const part of data.parts){const cap=k.componentSpecs?.find(s=>s.model===part.type)?.capabilities;if(!cap?.gpio)continue;
  for(const pin of g.model(part.id).pins){if(!cap.gpio.includes(pin.name)||requested.pinFunctions?.[part.id]?.[pin.name])continue;const n=g.net(part.id,pin.index),peers=(g.members.get(n)||[]).filter(x=>x.partId!==part.id);if(!peers.length)continue;
   const required=c.pinFunctions?.[part.id]?.[pin.name];
   const namedProtocol=peers.some(x=>['tx','rx','sda','scl','spi'].includes(x.pin.kind)||['MOSI','MISO','SCK','SCLK','CSN'].includes(x.pin.name));
   const ledLoad=peers.some(x=>{const p=g.parts.get(x.partId)!;return p.type.startsWith('resistor-')&&g.model(p.id).pins.some(pin=>(g.members.get(g.net(p.id,pin.index))||[]).some(m=>g.parts.get(m.partId)?.type.startsWith('led-')));});
   const protocol=namedProtocol||required?.startsWith('i2c-')||required?.startsWith('spi-')||required?.startsWith('uart-');
   const sensorOutput=peers.some(x=>['OUT','DO'].includes(x.pin.name));
   const motorEnable=peers.some(x=>g.parts.get(x.partId)?.type==='l298n'&&['ENA','ENB'].includes(x.pin.name));
   const pwmCondition=(motorEnable||ledLoad)?(cap.pwm.includes(pin.name)?' The selected pin has documented hardware PWM capability; that does not establish that PWM is enabled.':' '+pin.name+' has no documented hardware PWM capability. Digital on/off remains possible; hardware PWM candidates from the controller profile ('+cap.pwm.join(', ')+') require allocation and resource revalidation before use. Software-generated control remains conditional on supported timing and resources.'):'';
   if(protocol||sensorOutput||motorEnable||ledLoad)add('FIRMWARE_CONDITION','information',[part.id,...peers.map(x=>x.partId)],g.wireIds(n),[part.id+':'+pin.name,...peers.map(x=>x.partId+':'+x.pin.name)],['net-rules',...(k.evidence.some(e=>e.id===cap.evidence)?[cap.evidence]:[])],protocol?`Wiring implies the required ${required??"communication"} signal role, not the actual firmware mapping. Configure that role on ${pin.name}; remappable GPIO is not a confirmed swapped-bus fault without a fixed mapping. Unsatisfied mapping or timing can prevent communication; conflicting active drive can cause contention. Documented peripheral mappings (candidate alternatives,allocation/revalidation required): I2C ${JSON.stringify(cap.i2c)},SPI ${JSON.stringify(cap.spi)},UART ${JSON.stringify(cap.uart)}.`:sensorOutput?`Sensor output requires ${pin.name} to be an input. The wire does not prove the GPIO is configured as input; actively driving it may cause contention.`:`This output wiring supports digital on/off. Variable intensity or speed additionally needs supported hardware or software PWM; no hardware-PWM intent is inferred from the wire.${pwmCondition}`);
  }
 }
}
