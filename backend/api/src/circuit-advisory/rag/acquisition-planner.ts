import type {ArchiveData} from '../../../../../shared/contracts/circuits';
import type {WiringFinding} from '../../../../../shared/contracts/circuit-advisory';
import type {Topic} from './types';
/** Retrieval targets come from the connected device's role, never a generic "supply" fallback. */
export function electricalAcquisitionTargets(part:ArchiveData['parts'][number],data:ArchiveData,findings:WiringFinding[]):{topic:Topic;quantities:string[];localInputOnly?:string[]}{
 const connected=data.wires.some(w=>w.from.partId===part.id||w.to.partId===part.id);
 const relevant=findings.filter(f=>f.partIds.includes(part.id));
 const passive=['ldr-bare','potentiometer','push-button','power-switch','breadboard','breadboard-400'];
 if(part.type.startsWith('resistor-')||passive.includes(part.type))return{topic:'troubleshooting',quantities:[],localInputOnly:part.type==='ldr-bare'?['Actual resistance at the present illumination']:[]};
 if(!connected)return{topic:'test',quantities:[]};
 const motor=['dc-motor','water-pump'].includes(part.type),servo=['sg90','mg995'].includes(part.type),relay=part.type.startsWith('relay');
 if(motor)return{topic:'protection',quantities:['rated_voltage','startup_current','stall_current','inductive_suppression']};
 if(servo)return{topic:'supply',quantities:['operating_supply_voltage','stall_current','control_pulse_width','signal_voltage']};
 if(relay)return{topic:'protection',quantities:['coil_current','input_current','input_threshold','flyback_protection','contact_dc_inductive_rating','jd_vcc_topology']};
 if(part.type==='mq2')return{topic:'supply',quantities:['heater_voltage','heater_resistance','heater_power','board_supply_current','heater_supply_topology']};
 if(part.type==='soyo-sy42sth38-1684a')return{topic:'protection',quantities:['phase_resistance','rated_phase_current','winding_voltage','coil_map','driver_current_limit'],localInputOnly:['Selected driver current setting and peak/RMS definition','Actual active-phase sequence and thermal/load conditions']};
 if(part.type==='stepper')return{topic:'supply',quantities:['winding_voltage','winding_resistance','coil_map','coil_current']};
 if(['l298n','uln2003','tb6600'].includes(part.type))return{topic:'protection',quantities:['logic_supply_voltage','load_supply_voltage','output_current','clamp_topology','input_current','saturation_voltage']};
 if(part.type==='lm35'){const resistivelyLoaded=data.wires.some(w=>{const other=w.from.partId===part.id?w.to.partId:w.to.partId===part.id?w.from.partId:null;return data.parts.some(p=>p.id===other&&p.type.startsWith('resistor-'));});return{topic:resistivelyLoaded?'gpio':'supply',quantities:resistivelyLoaded?['output_current','output_load_stability']:['operating_supply_voltage','quiescent_current']};}
 if(['led-red','led-green'].includes(part.type)&&relevant.some(f=>['POLARITY','DC_LED_POLARITY'].includes(f.code)))return{topic:'protection',quantities:['reverse_voltage']};
 if(['led-red','led-green'].includes(part.type))return{topic:'protection',quantities:['forward_voltage','continuous_forward_current']};
 if(['led-rgb','seven-seg'].includes(part.type))return{topic:'protection',quantities:['forward_voltage','continuous_forward_current','common_polarity','pin_map']};
 if(part.type==='oled'&&data.wires.some(w=>[w.from,w.to].some(e=>e.partId===part.id)))return{topic:'i2c',quantities:['clock_cycle_period'],localInputOnly:['Actual bus clock and controller VDD/temperature; module supply is not controller VDD']};
 if(['lcd-1602','lcd-i2c','oled'].includes(part.type))return{topic:'supply',quantities:['operating_supply_voltage','supply_current','backlight_current','backlight_current_limiter','logic_voltage']};
 if(part.type==='buzzer')return{topic:'supply',quantities:['operating_supply_voltage','operating_current','drive_topology']};
 if(part.type==='power-source')return{topic:'supply',quantities:[],localInputOnly:['Chosen virtual output voltage','Declared source current limit; no manufacturer can determine the student setting']};
 if(['xl4015','s-60-12'].includes(part.type))return{topic:'supply',quantities:['input_voltage','output_voltage','output_current','thermal_derating','reverse_current']};
 if(part.type==='nrf24l01')return{topic:'spi',quantities:['operating_supply_voltage','peak_supply_current','logic_input_voltage','ce_timing']};
 if(['esp8266-module','hc05'].includes(part.type))return{topic:'uart',quantities:['operating_supply_voltage','peak_supply_current','logic_input_voltage','boot_straps']};
 if(['arduino-uno','arduino-nano','arduino-mega','esp32','esp8266','raspberry-pi-4'].includes(part.type))return{topic:'gpio',quantities:relevant.some(f=>f.code==='KNOWLEDGE_GAP')?['gpio_input_voltage','gpio_source_current','gpio_sink_current']:[],localInputOnly:['Actual firmware state and external USB/source capacity are not inferred from documentation']};
 if(relevant.length)return{topic:'supply',quantities:['operating_supply_voltage','supply_current','output_topology','logic_voltage']};
 return{topic:'test',quantities:[]};
}
