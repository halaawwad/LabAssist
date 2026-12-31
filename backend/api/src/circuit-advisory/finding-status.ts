/** Informational evidence/calculation metadata is guidance, not an unresolved electrical requirement. */
const guidance=new Set(['VIRTUAL_PROFILE','DECLARED_BUDGET','PROFILE_SCOPE','DOCUMENTED_SUPPLY','DOCUMENTED_LOAD','DOCUMENTED_VIRTUAL_MODEL','DOCUMENTED_LED_PROJECTION','DOCUMENTED_LED_AGGREGATE','LEARNED_FACT','MODULE_TOPOLOGY','MODULE_INPUT_BOUND','MODULE_WINDINGS','MODULE_PHASE_MAPPING','BIPOLAR_MODEL','MODULE_COIL_DC','MODULE_REGULATOR_MODEL','MODULE_MOTOR_MODEL','MODULE_MOTOR_POINTS','MODULE_RADIO_MODEL','GPIO_GROUP_ESTIMATE','BUZZER_DC_MODEL']);
/** Operating instructions are not evidence of an incorrect wire or a missing electrical rating. */
const operatingGuidance=new Set(['FIRMWARE_CONDITION','MODE','SERVO_TIMING','FLEXIBLE_BUS','UART_CONDITION','UART_CONFIGURATION_MATCH','LCD_MODE','INPUT_STATE','STATIC_CONTACT']);
export const isOperatingGuidance=(code:string)=>operatingGuidance.has(code);
export const isElectricalGuidance=(code:string)=>guidance.has(code)||isOperatingGuidance(code);
export const isWiringGuidance=(finding:{code:string;severity:string})=>finding.severity==='information'&&(isElectricalGuidance(finding.code)||isOperatingGuidance(finding.code));
