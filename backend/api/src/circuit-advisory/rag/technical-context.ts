import inventory from './component-registry';
import type {ArchiveData} from '../../../../../shared/contracts/circuits';
import type {Model} from '../engine';
import type {WiringFinding} from '../../../../../shared/contracts/circuit-advisory';
/** Per-request privacy gate: public catalog vocabulary and bounded electrical numbers only. */
export function publicElectricalContext(data:ArchiveData,models:Model[],focus:string[],findings:WiringFinding[]){
 const selected=new Set(focus);for(const w of data.wires)if(selected.has(w.from.partId)||selected.has(w.to.partId)){selected.add(w.from.partId);selected.add(w.to.partId);if(selected.size>=4)break;}
 const parts=data.parts.filter(p=>selected.has(p.id)).slice(0,4),refs=new Map(parts.map((p,i)=>[p.id,'c'+i]));
 const components=parts.map(p=>{const known=inventory.components.find(c=>c.id===p.type);if(!known)throw Error('Unsupported component cannot be sent externally');return {ref:refs.get(p.id)!,model:known.id,...(p.type==='l298n'&&typeof p.moduleSettings?.regulatorEnabled==='boolean'?{moduleSettings:{regulatorEnabled:p.moduleSettings.regulatorEnabled}}:['relay-2','relay-8'].includes(p.type)&&typeof p.moduleSettings?.relaySupplyJumper==='boolean'?{moduleSettings:{relaySupplyJumper:p.moduleSettings.relaySupplyJumper}}:{}),...(typeof p.voltage==='number'&&Number.isFinite(p.voltage)&&p.voltage>=0&&p.voltage<=30?{voltageV:p.voltage}:{}),...(typeof p.resistance==='number'&&Number.isFinite(p.resistance)&&p.resistance>0&&p.resistance<=1e9?{resistanceOhm:p.resistance}:{})};});
 const endpoint=(e:{partId:string;pin:number})=>{const p=parts.find(p=>p.id===e.partId);if(!p)return null;const pin=models.find(m=>m.id===p.type&&m.version===(p.modelVersion??1))?.pins.find(pin=>pin.index===e.pin);if(!pin||!inventory.components.find(c=>c.id===p.type)?.connectorNames.includes(pin.name))throw Error('Noncanonical pin cannot be sent externally');return {component:refs.get(e.partId)!,pin:pin.name};};
 const connections=data.wires.slice(0,100).flatMap(w=>{if(!refs.has(w.from.partId)||!refs.has(w.to.partId))return [];const a=endpoint(w.from),b=endpoint(w.to);return a&&b?[{from:a,to:b}]:[];}).slice(0,8);
 const diagnostics=findings.filter(f=>f.partIds.some(id=>refs.has(id))&&/^[A-Z_]{1,50}$/.test(f.code)).slice(0,6).map(f=>({code:f.code,severity:f.severity,components:[...new Set(f.partIds.flatMap(id=>refs.has(id)?[refs.get(id)!]:[]))]}));
 const result={policy:'public-electrical-only-v1' as const,components,connections,diagnostics,scope:'Static topology only; firmware and physical operation unknown',truncated:false};
 // Keep selected components and canonical topology ahead of redundant diagnostic codes.
 while(Buffer.byteLength(JSON.stringify(result))>2400&&result.diagnostics.length){result.diagnostics.pop();result.truncated=true;}
 while(Buffer.byteLength(JSON.stringify(result))>2400&&result.connections.length){result.connections.pop();result.truncated=true;}
 if(Buffer.byteLength(JSON.stringify(result))>2400)throw Error('Technical context bound');return result;
}

export type CircuitContextInput={data:ArchiveData;models:Model[];focus:string[];findings:WiringFinding[]};
