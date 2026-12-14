/** Match requested electrical quantities independently of coarse UI topics.
 * This selects untrusted evidence only; it never approves a fact or a wiring decision. */
const aliases:Record<string,string[]>={clock_cycle_period:["clock cycle time","i2c interface timing","i²c interface timing"],supply_current:['supply current','current consumption','working current'],operating_current:['operating current','current consumption','working current'],startup_current:['startup current','starting current','inrush current'],driver_current_limit:['current control setting','current limit','current setting'],continuous_forward_current:['dc forward current','forward current'],operating_supply_voltage:['recommended operating conditions','operating voltage','supply voltage'],logic_supply_voltage:['logic supply voltage'],quiescent_current:['quiescent current'],stall_current:['stall current'],forward_voltage:['forward voltage'],output_current:['output current','collector current'],collector_current:['collector current'],gpio_input_voltage:['input voltage'],phase_resistance:['resistance per phase','winding resistance','phase resistance'],rated_phase_current:['rated current','current per phase','phase current'],phase_inductance:['inductance per phase','phase inductance'],current_limit:['current control setting','current limit','current setting'],heater_resistance:['heater resistance'],heater_power:['heater consumption','heater power']};
export function quantityMatchesEvidence(quantity:string,text:string):boolean{const normalized=text.toLowerCase().replace(/\s+/g,' ');return(aliases[quantity]??[quantity.replaceAll('_',' ')]).some(alias=>normalized.includes(alias));}

/** A period from a parallel/SPI table must not satisfy an I2C timing query. */
export function interfaceEvidenceApplicable(topic:string,quantities:string[],text:string){
 if(topic!=='i2c'||!quantities.includes('clock_cycle_period'))return true;
 const normalized=text.replace(/I\s*[2²]\s*C/gi,'I2C');
 if(/(?:6800|8080|parallel|[34]-wire serial) interface timing/i.test(normalized))return false;
 return /I2C|two.wire|SDA|SCL/i.test(normalized);
}
