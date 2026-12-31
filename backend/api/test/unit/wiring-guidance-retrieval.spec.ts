import {enrichElectricalReview} from '../../src/circuit-advisory/rag/hybrid';
const data={parts:[{id:'controller',type:'esp32',x:0,z:0,rot:0}],wires:[]};
const finding=(code:string)=>({id:code,code,severity:'information',partIds:['controller'],wireIds:[],pins:['controller:GPIO21'],evidenceIds:[],corrections:[],title:code,reason:'An operating instruction, not evidence of a wiring fault.',effect:'No actual firmware state is inferred.',action:'Configure the signal when implementing firmware.'});
it.each(['FIRMWARE_CONDITION','MODE','FLEXIBLE_BUS','SERVO_TIMING','UART_CONDITION'])('does not retrieve datasheets or call AI merely to guess firmware: %s',async code=>{
 const review={status:'no_detected_issue',findings:[finding(code)],coverage:{unverifiedModels:[]},evidence:[]};
 const result=await enrichElectricalReview(data as never,{virtualProfiles:true},review as never,'local','isolated-test','en');
 expect(result.knowledgeGaps).toEqual([]);expect(result.apiCalls).toBe(0);expect(result.retrievals).toEqual([]);expect(result.review.findings).toEqual(review.findings);
});
