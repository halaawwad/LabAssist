import { validateComponentInfo } from "../../src/generated-catalog/aipm-component";
import { validateCustomPartSpec, customPartDefinition } from "../../src/generated-catalog/aipm-parts";
const physical = { modelType:"cable", shape:"flexible", dimensionsMm:{width:120,depth:2,height:2}, color:"#ff0000", material:"mixed", connectors:[{type:"female",location:"end"}], features:["insulated"] };
const input = {category:"Passive & Input", boardSizeMm:null, operatingVoltage:null, pins:[], physical};
describe("physical component specifications", () => {
 it("accepts an unpowered cable without a board or invented pins", () => {const result=validateCustomPartSpec(input); expect(result.spec?.physical).toEqual(physical); expect(result.spec?.operatingVoltage).toBeNull(); expect(customPartDefinition({id:"generated-test",name:"cable",spec:result.spec!}).pins).toEqual([]);});
 it("rejects unsafe voltage and invalid dimensions", () => {expect(validateCustomPartSpec({...input,operatingVoltage:{min:5,max:500}}).spec).toBeNull(); expect(validateCustomPartSpec({...input,physical:{...physical,dimensionsMm:{width:-1,depth:2,height:2}}}).spec).toBeNull();});
 it("keeps documented DIP numbering and derives its two-row pin positions", () => {
  const raw={category:"Passive & Input",boardSizeMm:null,operatingVoltage:{min:4.5,max:16},physical:{modelType:"generic",packageType:"dip",shape:"box",dimensionsMm:{width:10,depth:8,height:4},color:"#222222",material:"plastic",connectors:[],features:[]},pins:[
   {name:"GND",kind:"ground",logicVoltage:null,physicalNumber:1},{name:"TRIG",kind:"digital",logicVoltage:5,physicalNumber:2},{name:"OUT",kind:"digital",logicVoltage:5,physicalNumber:3},{name:"VCC",kind:"power",logicVoltage:null,physicalNumber:4},
  ]};
  const checked=validateCustomPartSpec(raw); expect(checked.spec).not.toBeNull();
  const def=customPartDefinition({id:"generated-dip",name:"Timer DIP",spec:checked.spec!});
  expect(def.pins.map(pin=>pin.physicalNumber)).toEqual([1,2,3,4]);
  expect(def.pins.map(pin=>pin.position?.[0])).toEqual([-0.28175,-0.28175,0.28175,0.28175]);
  expect(def.pins.every(pin=>pin.position)).toBe(true);
 });
 it("does not invent a physical number when the source omits it", () => {
  const checked=validateCustomPartSpec({...input,pins:[{name:"P1",kind:"passive",logicVoltage:null}]});
  expect(customPartDefinition({id:"generated-unknown-pin",name:"unknown",spec:checked.spec!}).pins[0]?.physicalNumber).toBeUndefined();
 });
});

it("validates a mocked structured Gemini fan response and rejects an unrelated board", () => {
 const ctx={name:"ventilation fan",language:"en" as const,projectTitle:"",projectParts:[]};
 const fan={ name:ctx.name, whatItIs:"A small ventilation fan moves air through an enclosure.", typicalPins:[], voltage:"Unknown", typicalUse:"Used to move air through a project enclosure.", projectFit:"This fan can provide airflow when correctly powered.", safetyNotes:["Check the manufacturer voltage before connecting the fan."], partSpec:{...input,category:"Actuators",physical:{...physical,modelType:"fan",shape:"box"}} };
 expect(validateComponentInfo(fan,ctx)?.partSpec?.physical?.modelType).toBe("fan");
 expect(validateComponentInfo({...fan,partSpec:{...fan.partSpec,physical:{...fan.partSpec.physical,modelType:"pcb",dimensionsMm:{width:40,depth:40,height:10}}}},ctx)).toBeNull();
});

it("accepts mechanical tubing with no electrical ratings or pins", () => {
 const result=validateCustomPartSpec({...input,physical:{...physical,modelType:"tube",shape:"cylinder"}});
 expect(result.spec?.physical?.modelType).toBe("tube");
 expect(result.spec?.operatingVoltage).toBeNull();
 expect(result.spec?.pins).toEqual([]);
});
