import type {AnalysisConditions} from '../conditions';
import type {ArchiveData} from '../../../../../shared/contracts/circuits';
import type {WiringFinding} from '../../../../../shared/contracts/circuit-advisory';
/** Runtime inputs cannot be learned from a datasheet. Paths identify exactly what is absent. */
export function missingOperatingInputs(part:ArchiveData['parts'][number],findings:WiringFinding[],c:AnalysisConditions):string[]{
 const relevant=findings.filter(f=>f.partIds.includes(part.id)),codes=new Set(relevant.map(f=>f.code)),id=part.id,out:string[]=[];
 if(part.type==='power-source'&&c.sourceLimitsA?.[id]===undefined&&c.sourceCapacitiesA?.[id]===undefined)out.push(`sourceLimitsA[${id}] in A: selected supply current capacity/current-limit setting`);
 if(['dc-motor','water-pump','sg90','mg995'].includes(part.type)&&!c.loadCurrentsA?.[id]&&!c.currentProfilesA?.[id]&&[...codes].some(x=>['POWER_BUDGET','PROTECTION_UNKNOWN','MODEL'].includes(x)))out.push(`loadCurrentsA[${id}] {min,max,operatingCondition}: load/startup/stall state at the actual voltage; manufacturer bounds must match the selected variant`);
 if(['relay-2','relay-8'].includes(part.type)){if(part.moduleSettings?.relaySupplyJumper===undefined)out.push(`parts[${id}].moduleSettings.relaySupplyJumper: connected or removed`);if(part.enabled===undefined&&!c.currentProfilesA?.[id]?.relayChannels&&codes.has('POWER_BUDGET'))out.push(`parts[${id}].enabled or per-channel energized states: simultaneous coil demand is unknown`);}
 if(part.type==='l298n'&&part.moduleSettings?.regulatorEnabled===undefined)out.push(`parts[${id}].moduleSettings.regulatorEnabled: connected or removed`);
 if(['l298n','tb6600'].includes(part.type)&&codes.has('DRIVER_CONDITION')&&!c.driverOutputStates?.[id])out.push(`driverOutputStates[${id}]: actual HIGH/LOW/high-impedance states; a shared output net alone does not prove active shoot-through`);
 if(part.type==='tb6600'&&codes.has('DRIVER_CURRENT_SETTING'))out.push(`Driver DIP current selection plus its documented peak/RMS definition; a printed switch value alone does not identify winding RMS current`);
 if(codes.has('UART_CONDITION')&&c.uartBaud?.[id]===undefined)out.push(`uartBaud[${id}] and frame format: actual endpoint settings,not a manufacturer maximum rate`);
 if(['arduino-uno','arduino-nano','arduino-mega','esp32','esp8266','raspberry-pi-4'].includes(part.type)&&codes.has('FIRMWARE_CONDITION')&&!c.pinFunctions?.[id])out.push(`pinFunctions[${id}] and intended signal mode: wiring constrains valid functions but does not reveal running firmware`);
 if(part.type==='mq2'&&codes.has('MODULE_HEATER'))out.push(`Observed warmup time/calibration state; do not interpret an electrical connection as a verified gas measurement`);
 return out;
}
