import {enrichElectricalReview} from '../../src/circuit-advisory/rag/hybrid';
const data={parts:[{id:'controller',type:'esp32',x:0,z:0,rot:0}],wires:[]};
const finding=(code:string)=>({id:code,code,severity:'information',partIds:['controller'],wireIds:[],pins:['controller:GPIO21'],evidenceIds:[],corrections:[],title:code,reason:'An operating instruction, not evidence of a wiring fault.',effect:'No actual firmware state is inferred.',action:'Configure the signal when implementing firmware.'});
it.each(['local','rag','openai'] as const)('does not retrieve datasheets or call AI merely to guess firmware in %s mode',async mode=>{for(const code of ['FIRMWARE_CONDITION','MODE','FLEXIBLE_BUS','SERVO_TIMING','UART_CONDITION']){
 const review={status:'no_detected_issue',findings:[finding(code)],coverage:{unverifiedModels:[]},evidence:[]};
 const result=await enrichElectricalReview(data as never,{virtualProfiles:true},review as never,mode,'isolated-test','en');
 for(const gap of result.knowledgeGaps){expect(gap.kind).toBe('local_operating_inputs');expect(gap.retrievableQuantities).toEqual([]);expect(gap.needed).toEqual([]);expect(gap.cannotRetrieve.length).toBeGreaterThan(0);}
 if(code==='FIRMWARE_CONDITION')expect(result.knowledgeGaps[0].cannotRetrieve[0]).toContain('pinFunctions[controller]');
 if(code==='UART_CONDITION')expect(result.knowledgeGaps[0].cannotRetrieve[0]).toContain('uartBaud[controller]');
 expect(result.apiCalls).toBe(0);expect(result.retrievals).toEqual([]);expect(result.review.findings).toEqual(review.findings);
}});
