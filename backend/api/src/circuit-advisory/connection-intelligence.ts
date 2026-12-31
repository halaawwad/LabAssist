import {resolvedModule} from './module-models';
import {virtualControllerProfiles} from './connection-knowledge';
import type {ArchiveData} from "../../../../shared/contracts/circuits";
import type {WiringFinding,WiringLanguage} from "../../../../shared/contracts/circuit-advisory";
import type {Model} from "./engine";
import type {WiringKnowledge,CapabilityMap} from "./knowledge-types";
import type {AnalysisConditions} from "./conditions";
import {buildCircuitGraph} from "./graph";
type Add=(code:string,severity:WiringFinding['severity'],parts:string[],wires:string[],pins:string[],evidence:string[],detail?:string)=>void;
export function connectionIntelligence(data:ArchiveData,models:Model[],k:WiringKnowledge,c:AnalysisConditions,add:Add,findings:WiringFinding[],language:WiringLanguage){
 const g=buildCircuitGraph(data,models,undefined,k),english=language==='en';
 const spec=(id:string)=>{const base=k.componentSpecs?.find(s=>s.model===g.parts.get(id)?.type&&s.modelVersion===(g.parts.get(id)?.modelVersion??1));if(!base)return undefined;const reviewed=c.virtualProfiles?virtualControllerProfiles.find(p=>p.model===base.model):undefined;return{...base,capabilities:(base.capabilities??reviewed?.capabilities) as CapabilityMap|undefined};};
 const actuator=new Set(['sg90','mg995','dc-motor','water-pump','relay','relay-2','relay-8','stepper','mq2']);
 for(const load of data.parts){
  if(load.type==='power-source')continue;
  for(const pin of g.model(load.id).pins.filter(p=>p.kind==='power'&&p.direction==='in'||spec(load.id)?.requiredSupplyPins.includes(p.name))){
   const n=g.net(load.id,pin.index);
   for(const peer of g.members.get(n)??[]){if(peer.partId===load.id||!(spec(peer.partId)?.capabilities?.gpio.includes(peer.pin.name)||spec(peer.partId)?.capabilities?.inputOnly.includes(peer.pin.name)||c.virtualProfiles&&virtualControllerProfiles.find(p=>p.model===g.parts.get(peer.partId)?.type)?.reservedPins.includes(peer.pin.name)))continue;
    const members=g.members.get(n)??[];
    const actualSupply=members.some(x=>{const owner=g.parts.get(x.partId);return owner?.type==='power-source'&&x.pin.name==='PLUS'&&owner.voltage!==undefined||owner&&['arduino-uno','arduino-nano','arduino-mega','esp32','esp8266','raspberry-pi-4'].includes(owner.type)&&['5V','3V3'].includes(x.pin.name);});
    const receiverMode=c.pinFunctions?.[peer.partId]?.[peer.pin.name];
    if(actualSupply||['gpio-input','adc','uart-rx','spi-miso'].includes(receiverMode??''))continue;
    const documentedLimit=k.facts.find(f=>f.model===g.parts.get(peer.partId)?.type&&f.quantity==='pinout_maximum_current'&&f.pins.includes(peer.pin.name));
    const moduleProfile=resolvedModule(load,k),inputLoopOnly=moduleProfile?.inputIsolation===true&&load.moduleSettings?.relaySupplyJumper===false&&pin.name==='VCC';
    let detail=english?`Power terminal ${load.id}:${pin.name} is connected to GPIO ${peer.partId}:${peer.pin.name}. ${documentedLimit?String(documentedLimit.value)+' '+documentedLimit.unit+' documented pinout limit. ':''}Operating, startup and stall currents are not inferred from the mesh.`:`طرف التغذية ${load.id}:${pin.name} موصول بطرف GPIO ${peer.partId}:${peer.pin.name}. ${documentedLimit?String(documentedLimit.value)+' '+documentedLimit.unit+' حد الطرف حسب المخطط. ':''}تيار التشغيل والبدء والتوقف لا يُخمّن من شكل القطعة.`;
    if(inputLoopOnly)detail=english?'With the reviewed jumper removed, this VCC powers only the optocoupler input loop; coil power is on JD_VCC. GPIO gating is conditional on input-loop current, valid output levels, the sink reference and firmware. Coil startup current must not be assigned to this input terminal.':'مع فصل الجمپر الموثق، VCC يغذي حلقة دخل العازل فقط والملفات على JD_VCC. استخدام GPIO هنا مشروط بتيار الدخل ومستوياته ومرجع السحب والبرنامج؛ لا ننسب تيار الملفات لهذا الطرف.';
    add('GPIO_POWER',actuator.has(load.type)&&!inputLoopOnly?'error':'warning',[load.id,peer.partId],g.wireIds(n),[load.id+':'+pin.name,peer.partId+':'+peer.pin.name],[...(moduleProfile?.evidenceIds??[]),...(load.type==='sg90'?['gpio-power-role']:[]),...(documentedLimit?.evidenceIds??[]),...(spec(peer.partId)?.evidenceIds??[]),...(spec(load.id)?.evidenceIds??[])],detail);
    const added=findings.find(f=>f.code==='GPIO_POWER'&&f.pins.includes(load.id+':'+pin.name));if(added){added.actual=english?'GPIO used as load supply':'استخدام GPIO لتغذية الحمل';added.expected=inputLoopOnly?(english?'Verified optocoupler input-loop drive conditions; separate coil supply':'شروط قيادة دخل العازل متحققة مع تغذية ملفات مستقلة'):(english?'Suitable regulated supply; verified startup/stall capacity':'مصدر تغذية منظم مناسب مع قدرة تيار تشغيل وبدء موثقة');}
   }
  }
  if(['sg90','mg995'].includes(load.type)){
   const signal=g.model(load.id).pins.find(p=>p.name==='SIGNAL'),ground=g.model(load.id).pins.find(p=>p.kind==='ground');
   if(signal){const n=g.net(load.id,signal.index);for(const peer of g.members.get(n)??[]){const cap=spec(peer.partId)?.capabilities;if(peer.partId===load.id||!cap?.gpio.includes(peer.pin.name)||cap.inputOnly.includes(peer.pin.name))continue;const mode=c.pinFunctions?.[peer.partId]?.[peer.pin.name];if(mode==='servo-control'||!mode)add('SERVO_TIMING','information',[load.id,peer.partId],g.wireIds(n),[load.id+':SIGNAL',peer.partId+':'+peer.pin.name],[...(['arduino-uno','arduino-nano','arduino-mega'].includes(g.parts.get(peer.partId)?.type??'')?['arduino-servo-avr-1.2.2']:[]),cap.evidence],english?`${peer.pin.name} can drive software/timer-generated servo pulses; hardware PWM is not required. Wiring does not prove a pulse generator is running; timing, supply current and logic-level conditions remain required.`:`${peer.pin.name} يمكنه توليد نبضات Servo برمجيًا أو بالمؤقت؛ Hardware PWM ليس شرطًا. التشبيك لا يثبت أن النبضات شغالة؛ يلزم تحقق توقيتها والتغذية ومستويات الإشارة.`);}}
   if(ground&&data.wires.some(w=>w.from.partId===load.id||w.to.partId===load.id)&&!g.wireIds(g.net(load.id,ground.index)).length)add('GROUND','warning',[load.id],[],[load.id+':'+ground.name],['net-rules'],english?`${load.id}:GND is not connected.`:`${load.id}:GND غير موصول.`);
  }
 }
 for(const source of data.parts.filter(p=>p.type==='power-source'&&p.voltage===5)){
  const plus=g.model(source.id).pins.find(p=>p.name==='PLUS'),minus=g.model(source.id).pins.find(p=>p.name==='MINUS');if(!plus||!minus)continue;
  for(const board of data.parts.filter(p=>p.type==='arduino-uno')){const rail=g.model(board.id).pins.find(p=>p.name==='5V'),ground=g.model(board.id).pins.find(p=>p.kind==='ground');if(!rail||!ground)continue;
   if(g.net(source.id,plus.index)===g.net(board.id,rail.index)&&g.net(source.id,minus.index)===g.net(board.id,ground.index)&&g.net(source.id,plus.index)!==g.net(source.id,minus.index))add('DIRECT_RAIL','warning',[source.id,board.id],g.wireIds(g.net(board.id,rail.index)),[board.id+':5V'],['uno-5v-rail'],english?'5 V nominal rail compatibility established. Direct rail feeding bypasses input regulation/selection: USB isolation, regulation, polarity and source current capacity still require verification.':'توافق الجهد الاسمي 5V متحقق. التغذية المباشرة تتجاوز تنظيم/اختيار الدخل؛ يلزم تحقق عزل USB وتنظيم المصدر وقطبيته وقدرته.');
  }
 }
 for(const f of findings){if(f.code==='MODEL'&&f.partIds.length===1){const p=g.parts.get(f.partIds[0]!);if(p&&['sg90','mg995'].includes(p.type)&&!((k['verifiedVirtualProfiles']??[]) as Array<{id:string;model:string}>).some(v=>v.model===p.type&&v.id===c.componentVariants?.[p.id])){f.title=english?'Servo identity and current envelope remain unverified':'هوية السيرفو ومدى التيار غير مثبتين';f.reason=english?'Control and supply terminals are recognized. The exact physical variant, running/startup/stall current and source capacity are not documented by this virtual model.':'أطراف التحكم والتغذية معروفة. النسخة الفيزيائية الدقيقة وتيارات التشغيل والبدء والتوقف وقدرة المصدر غير موثقة بهذا النموذج الافتراضي.';}}if(f.code==='POWER_BUDGET'&&f.severity==='information'){f.title=english?'Supply capacity or load-current data missing':'قدرة المصدر أو بيانات تيار الحمل ناقصة';const specific=f.reason;f.reason=(english?'Total current is unresolved, not a confirmed overload. ':'مجموع التيار غير محسوم؛ ليس حملًا زائدًا مؤكدًا. ')+specific;}if(f.code==='POWER_BUDGET'&&f.severity==='warning')f.title=english?'Possible supply overload at the declared upper bound':'احتمال تجاوز قدرة المصدر عند الحد الأعلى المعلن';if(f.code==='POWER_BUDGET'&&f.severity==='error')f.title=english?'Declared load exceeds supply capacity':'الحمل المعلن يتجاوز قدرة المصدر';}
}
