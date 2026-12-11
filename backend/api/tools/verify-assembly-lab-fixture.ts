import {normalizeCompactComponent} from '../src/generated-catalog/compact-component';
import {withEngineering} from '../src/generated-catalog/generated-catalog.service';
import {customPartDefinition} from '../src/generated-catalog/aipm-parts';
import {validateLabCandidate} from '../src/generated-catalog/candidate-renderer';
const raw={size:[24,8,18],parts:[{type:'pcb',size:[24,1.6,18],position:[0,.8,0],color:'black'}, {type:'maleHeader',size:[8,3,3],position:[0,3.1,0],color:'black',rows:1,columns:3,pitch:2.54}],buildPlan:[{builder:'pcb',part:0},{builder:'maleHeader',part:1,parent:0,anchor:'top',position:[0,0,0]}],pins:[{name:'VIN',kind:'power',function:'power input',source:0,part:1,contactIndex:0,mappingSource:0,mappingOrientation:'part-local'}]};
async function main(){const result=normalizeCompactComponent(raw,'Example 123',[{index:0,url:'https://example.test/spec.pdf',title:'fixture',kind:'pdf',tier:'manufacturer'} as any]);if(!result.value)throw Error(result.rejected.join('; '));const info=withEngineering(result.value,result.value.engineering);const definition={...customPartDefinition({id:'generated-offline-interaction',name:'offline fixture',spec:info.partSpec}),spec:info.partSpec,engineering:info.engineering};console.log(JSON.stringify(await validateLabCandidate(definition)));}
main().catch(e=>{console.error(e);process.exitCode=1});
