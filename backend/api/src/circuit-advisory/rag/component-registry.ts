/** Cumulative component registry projection. Historical V7 JSON remains immutable. */
import base from '../data/wiring-component-knowledge.v7.json';
import extension from '../data/wiring-bipolar-motor.v29.json';
import model from '../../../../../shared/catalog/soyo-sy42sth38-1684a.json';
const original=base.components.find(c=>c.id==='stepper')!;
const sourceIds=extension.evidence.map(e=>e.id);
const bipolar={...original,id:model.id,catalogName:model.name,componentRevision:'SOYO SY42STH38-1684A drawing060038079',identityStatus:'documented_virtual_model',sourceIds,connectorNames:model.pins.map(p=>p.name),procedureIds:[],functionalCoverage:'documented_winding_static_checks',missingInformation:['Exact driver revision and current-limit peak/RMS definition','Source capacity,active phase duty,thermal mounting and operating firmware'],parameterContract:{...original.parameterContract,model:model.id,catalogName:model.name,manufacturer:'SOYO',partNumber:'SY42STH38-1684A',moduleRevision:'Drawing060038079',identityStatus:'documented_virtual_model',sourceIds,pins:model.pins.map((p,i)=>({canonicalIndex:i,canonicalName:p.name,catalogKind:p.kind,catalogDirection:p.dir,physicalNumber:null,electricalRoleVerified:true})),requiredParameters:['driver_current_limit','driver_peak_rms_definition','source_capacity','thermal_conditions']}};
export default {...base,components:[...base.components,bipolar]};
