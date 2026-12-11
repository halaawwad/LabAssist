import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {normalizeCompactComponent} from '../src/generated-catalog/compact-component';
import {customPartDefinition} from '../src/generated-catalog/aipm-parts';
import {assemblyReadinessErrors} from '../src/generated-catalog/candidate-validation';
import {renderCandidate} from '../src/generated-catalog/candidate-renderer';
async function main(){
 const raw=JSON.parse(readFileSync('test/fixtures/live-bme280-extraction.json','utf8'));
 const request=JSON.parse(readFileSync('../../temp/manual-bme280/analysis/latest-request.json','utf8'));
 const result=normalizeCompactComponent(raw,'Adafruit BME280 2652',request.sources);
 const out=resolve('../../temp/manual-bme280/compiler-replay');mkdirSync(out,{recursive:true});
 if(!result.value) throw Error(result.rejected.join('; '));
 const {engineering,partSpec}=result.value;
 const ready=assemblyReadinessErrors(raw,engineering);
 writeFileSync(resolve(out,'diagnostics.json'),JSON.stringify({repaired:result.repaired,readinessErrors:ready,engineering},null,2));
 const definition={...customPartDefinition({id:'generated-offline-replay',name:'Offline replay',spec:partSpec}),engineering};
 const views=await renderCandidate(definition);
 for(const [name,data] of Object.entries(views))writeFileSync(resolve(out,`${name}.png`),Buffer.from(data,'base64'));
 console.log(JSON.stringify({output:out,readinessErrors:ready,dimensions:engineering.dimensions,terminals:engineering.terminals.length}));
}
main().catch(e=>{console.error(e);process.exitCode=1});
