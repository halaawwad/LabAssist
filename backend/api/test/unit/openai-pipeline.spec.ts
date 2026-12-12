import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCanvas} from '@napi-rs/canvas';
import {Role} from '../../src/common/security/identity';
import {GeneratedCatalogService} from '../../src/generated-catalog/generated-catalog.service';
import * as sources from '../../src/generated-catalog/technical-sources';
import * as pdf from '../../src/generated-catalog/pdf-evidence';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
import * as budgets from '../../src/generated-catalog/openai-budget';

it('runs discovery, actual evidence collection, extraction, compilation, review and persistence with mocked providers',async()=>{
  const names=['COMPONENT_AI_PROVIDER','COMPONENT_DISCOVERY_PROVIDER','COMPONENT_OPENAI_BUDGET_ID','COMPONENT_OPENAI_BUDGET_USD','COMPONENT_OPENAI_PAID_REQUESTS_ENABLED','COMPONENT_OPENAI_COUNTING_APPROVED','OPENAI_API_KEY','COMPONENT_EVIDENCE_DIRECTORY'];
  const old=Object.fromEntries(names.map(k=>[k,process.env[k]]));
  const oldFetch=global.fetch;
  Object.assign(process.env,{COMPONENT_AI_PROVIDER:'openai',COMPONENT_DISCOVERY_PROVIDER:'openai',COMPONENT_OPENAI_BUDGET_ID:'unit',COMPONENT_OPENAI_BUDGET_USD:'0.50',COMPONENT_OPENAI_PAID_REQUESTS_ENABLED:'1',COMPONENT_OPENAI_COUNTING_APPROVED:'1',OPENAI_API_KEY:'test-only',COMPONENT_EVIDENCE_DIRECTORY:mkdtempSync(join(tmpdir(),'openai-pipeline-'))});
  const canvas=createCanvas(500,350),ctx=canvas.getContext('2d');ctx.fillStyle='#336699';ctx.fillRect(0,0,500,350);ctx.fillStyle='#eeeeee';ctx.fillRect(120,80,240,180);
  const image=canvas.toBuffer('image/png'),image64=image.toString('base64');
  const product='Texas Instruments TEST123',productUrl='https://www.ti.com/product/TEST123',pdfUrl='https://www.ti.com/lit/TEST123.pdf',imageUrl='https://www.ti.com/image/TEST123.png';
  const raw:any={revision:'A',size:[20,4,10],parts:[{type:'pcb',size:[20,1,10],position:[0,.5,0],color:'black',cutouts:[{kind:'hole',shape:'cylinder',diameter:1,position:[-2,0,3]},{kind:'hole',shape:'cylinder',diameter:1,position:[2,0,3]}]},{type:'chip',size:[2,1,2],position:[0,1.5,0]}],buildPlan:[{builder:'pcb',part:0},{builder:'chip',part:1,parent:0,anchor:'top'}],pins:[{id:'a',name:'VIN',kind:'power',function:'supply',terminalType:'pad',source:0,position:[-2,1,3],mappingSource:0,mappingOrientation:'part-local'},{id:'b',name:'GND',kind:'ground',function:'ground',terminalType:'pad',source:0,position:[2,1,3],mappingSource:0,mappingOrientation:'part-local'}],visualInventory:[]};
  const report={identity:'MATCH',shape:'ok',inventory:'ok',placement:'ok',connectors:'ok',materials:'ok',markings:'ok',uncertainty:'fixture',verdict:'PASS',issues:[],corrections:[]};
  const calls:any[]=[];
  const reserve=jest.fn(async(_stage:any,_bounds:any)=>{}),settle=jest.fn(async(_stage:any,_usage:any)=>{});
  jest.spyOn(budgets,'databaseOpenAiBudget').mockReturnValue({claimCount:jest.fn(async()=>{}),recordCount:jest.fn(async()=>{}),reserve,settle});
  global.fetch=jest.fn(async(_url:any,init:any)=>{
    const body=JSON.parse(init.body);
    if(String(_url).endsWith('/input_tokens')) return new Response(JSON.stringify({object:'response.input_tokens',input_tokens:1000}),{status:200});
    calls.push(body);
    const stage=body.tools?'discovery':calls.length===2?'extraction':'review';
    const value=stage==='discovery'?'sources':JSON.stringify(stage==='extraction'?raw:report);
    return new Response(JSON.stringify({status:'completed',usage:{input_tokens:1000,output_tokens:200},output:[...(stage==='discovery'?[{type:'web_search_call',action:{type:'search',sources:[{url:productUrl,title:product},{url:pdfUrl,title:product}]}}]:[]),{type:'message',content:[{type:'output_text',text:value}]}]}),{status:200});
  }) as any;
  const realFind=sources.findEvidence;
  jest.spyOn(sources,'findEvidence').mockImplementation((name,options)=>realFind(name,{...options,fetchSource:async(url)=>{
    if(url===productUrl)return {url,type:'text/html',body:Buffer.from(`<title>${product}</title><meta property="og:image" content="${imageUrl}"><a href="${pdfUrl}">${product} datasheet</a><p>${product} ${'official product information '.repeat(20)}</p>`)};
    if(url===pdfUrl)return {url,type:'application/pdf',body:Buffer.from('%PDF-1.4\nsynthetic')};
    if(url===imageUrl)return {url,type:'image/png',body:image};
    throw new Error('unexpected fixture URL');
  }}));
  jest.spyOn(pdf,'extractPdfSections').mockResolvedValue([{url:pdfUrl,page:1,purpose:'pinout',text:`product=${product}; revision=A; orientation=top+x+z; terminal=VIN; x=-2; z=3\nproduct=${product}; revision=A; orientation=top+x+z; terminal=GND; x=2; z=3`}]);
  jest.spyOn(renderer,'renderCandidate').mockResolvedValue({top:image64,bottom:image64,front:image64,rear:image64,left:image64,right:image64,perspective:image64});
  jest.spyOn(renderer,'validateLabCandidate').mockResolvedValue({terminalCount:2,rotations:4,serialized:true} as any);
  let saved=false;const sql:string[]=[];
  const execute=jest.fn(async(s:TemplateStringsArray)=>{const q=s.join('?');sql.push(q);if(q.includes('INSERT INTO labassist_student.catalog_parts'))saved=true;return 1;});
  const tx={$executeRaw:execute,$queryRaw:jest.fn(async(s:TemplateStringsArray)=>s.join('?').includes('AS direct')&&saved?[{key:'generated-existing',name_en:product,name_ar:product,direct:true,model:'TEST123'}]:[])};
  try {
    const service=new GeneratedCatalogService({$executeRaw:execute,$transaction:async(fn:any)=>fn(tx)} as any);
    expect((await service.resolve({id:'s',role:Role.STUDENT} as any,product)).generated).toBe(true);
    expect(calls).toHaveLength(3);expect(reserve.mock.calls.map(call=>call[0])).toEqual(['discovery','extraction','review']);
    expect(calls[1].input[0].content.some((p:any)=>p.type==='input_file')).toBe(true);
    expect(calls[1].input[0].content.some((p:any)=>p.type==='input_image')).toBe(true);
    expect(sql.some(q=>q.includes('INSERT INTO labassist_student.catalog_models'))).toBe(true);
    expect((await service.resolve({id:'s2',role:Role.STUDENT} as any,product)).generated).toBe(false);expect(calls).toHaveLength(3);
  } finally {global.fetch=oldFetch;jest.restoreAllMocks();for(const k of names){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
},60000);

it('reserves pin-mapping readings and a bounded correction review as separate ledger stages',async()=>{
  const names=['COMPONENT_AI_PROVIDER','COMPONENT_DISCOVERY_PROVIDER','COMPONENT_OPENAI_BUDGET_ID','COMPONENT_OPENAI_BUDGET_USD','COMPONENT_OPENAI_PAID_REQUESTS_ENABLED','COMPONENT_OPENAI_COUNTING_APPROVED','OPENAI_API_KEY','COMPONENT_EVIDENCE_DIRECTORY','COMPONENT_OPENAI_PIN_MAPPING_READINGS','COMPONENT_OPENAI_MAX_CORRECTIONS','COMPONENT_CANDIDATE_DIRECTORY'];
  const old=Object.fromEntries(names.map(k=>[k,process.env[k]]));
  const oldFetch=global.fetch;
  Object.assign(process.env,{COMPONENT_AI_PROVIDER:'openai',COMPONENT_DISCOVERY_PROVIDER:'openai',COMPONENT_OPENAI_BUDGET_ID:'unit',COMPONENT_OPENAI_BUDGET_USD:'0.50',COMPONENT_OPENAI_PAID_REQUESTS_ENABLED:'1',COMPONENT_OPENAI_COUNTING_APPROVED:'1',OPENAI_API_KEY:'test-only',COMPONENT_EVIDENCE_DIRECTORY:mkdtempSync(join(tmpdir(),'openai-pipeline-')),COMPONENT_CANDIDATE_DIRECTORY:mkdtempSync(join(tmpdir(),'openai-candidates-')),COMPONENT_OPENAI_PIN_MAPPING_READINGS:'2',COMPONENT_OPENAI_MAX_CORRECTIONS:'1'});
  const canvas=createCanvas(500,350),ctx=canvas.getContext('2d');ctx.fillStyle='#336699';ctx.fillRect(0,0,500,350);ctx.fillStyle='#eeeeee';ctx.fillRect(120,80,240,180);
  const image=canvas.toBuffer('image/png'),image64=image.toString('base64');
  const product='Texas Instruments TEST123',productUrl='https://www.ti.com/product/TEST123',pdfUrl='https://www.ti.com/lit/TEST123.pdf',imageUrl='https://www.ti.com/image/TEST123.png';
  const raw:any={revision:'A',size:[20,4,10],parts:[{type:'pcb',size:[20,1,10],position:[0,.5,0],color:'black',cutouts:[{kind:'hole',shape:'cylinder',diameter:1,position:[-2,0,3]},{kind:'hole',shape:'cylinder',diameter:1,position:[2,0,3]}]},{type:'chip',size:[2,1,2],position:[0,1.5,0]}],buildPlan:[{builder:'pcb',part:0},{builder:'chip',part:1,parent:0,anchor:'top'}],pins:[{id:'a',name:'VIN',kind:'power',function:'supply',terminalType:'pad',source:0,position:[-2,1,3],mappingSource:0,mappingOrientation:'part-local'},{id:'b',name:'GND',kind:'ground',function:'ground',terminalType:'pad',source:0,position:[2,1,3],mappingSource:0,mappingOrientation:'part-local'}],visualInventory:[]};
  const report={identity:'MATCH',shape:'ok',inventory:'ok',placement:'ok',connectors:'ok',materials:'ok',markings:'ok',uncertainty:'fixture',verdict:'PASS',issues:[],corrections:[]};
  const calls:any[]=[];
  const reserve=jest.fn(async(_stage:any,_bounds:any)=>{}),settle=jest.fn(async(_stage:any,_usage:any)=>{});
  jest.spyOn(budgets,'databaseOpenAiBudget').mockReturnValue({claimCount:jest.fn(async()=>{}),recordCount:jest.fn(async()=>{}),reserve,settle});
  global.fetch=jest.fn(async(_url:any,init:any)=>{
    const body=JSON.parse(init.body);
    if(String(_url).endsWith('/input_tokens')) return new Response(JSON.stringify({object:'response.input_tokens',input_tokens:1000}),{status:200});
    calls.push(body);
    const instructions=String(body.instructions);
    const stage=body.tools?'discovery':instructions.includes('which documented terminal')?'mapping':instructions.includes('Independently compare')?'review':'extraction';
    const reviews=calls.filter(c=>String(c.instructions).includes('Independently compare')).length;
    const needs={...report,verdict:'NEEDS_CORRECTION',issues:[{severity:'major',description:'Board colour differs',evidence:'REFERENCE 1'}],corrections:[{action:'set',part:0,field:'color',valueJson:'"green"',evidence:'REFERENCE 1'}]};
    const value=stage==='discovery'?'sources':JSON.stringify(stage==='extraction'?raw:stage==='mapping'?{product,revision:'A',observations:[]}:reviews===1?needs:report);
    return new Response(JSON.stringify({status:'completed',usage:{input_tokens:1000,output_tokens:200},output:[...(stage==='discovery'?[{type:'web_search_call',action:{type:'search',sources:[{url:productUrl,title:product},{url:pdfUrl,title:product}]}}]:[]),{type:'message',content:[{type:'output_text',text:value}]}]}),{status:200});
  }) as any;
  const realFind=sources.findEvidence;
  jest.spyOn(sources,'findEvidence').mockImplementation((name,options)=>realFind(name,{...options,fetchSource:async(url)=>{
    if(url===productUrl)return {url,type:'text/html',body:Buffer.from(`<title>${product}</title><meta property="og:image" content="${imageUrl}"><a href="${pdfUrl}">${product} datasheet</a><p>${product} ${'official product information '.repeat(20)}</p>`)};
    if(url===pdfUrl)return {url,type:'application/pdf',body:Buffer.from('%PDF-1.4\nsynthetic')};
    if(url===imageUrl)return {url,type:'image/png',body:image};
    throw new Error('unexpected fixture URL');
  }}));
  jest.spyOn(pdf,'extractPdfSections').mockResolvedValue([{url:pdfUrl,page:1,purpose:'pinout',text:`product=${product}; revision=A; orientation=top+x+z; terminal=VIN; x=-2; z=3\nproduct=${product}; revision=A; orientation=top+x+z; terminal=GND; x=2; z=3`}]);
  jest.spyOn(renderer,'renderCandidate').mockResolvedValue({top:image64,bottom:image64,front:image64,rear:image64,left:image64,right:image64,perspective:image64});
  jest.spyOn(renderer,'validateLabCandidate').mockResolvedValue({terminalCount:2,rotations:4,serialized:true} as any);
  let saved=false;const sql:string[]=[];
  const execute=jest.fn(async(s:TemplateStringsArray)=>{const q=s.join('?');sql.push(q);if(q.includes('INSERT INTO labassist_student.catalog_parts'))saved=true;return 1;});
  const tx={$executeRaw:execute,$queryRaw:jest.fn(async(s:TemplateStringsArray)=>s.join('?').includes('AS direct')&&saved?[{key:'generated-existing',name_en:product,name_ar:product,direct:true,model:'TEST123'}]:[])};
  try {
    const service=new GeneratedCatalogService({$executeRaw:execute,$transaction:async(fn:any)=>fn(tx)} as any);
    expect((await service.resolve({id:'s',role:Role.STUDENT} as any,product)).generated).toBe(true);
    expect(calls).toHaveLength(6);expect(reserve.mock.calls.map(call=>call[0])).toEqual(['discovery','extraction','pin-mapping-a','pin-mapping-b','review','review-2']);
    expect(settle.mock.calls.map(call=>call[0])).toEqual(reserve.mock.calls.map(call=>call[0]));
    expect(sql.some(q=>q.includes('INSERT INTO labassist_student.catalog_models'))).toBe(true);
    expect((await service.resolve({id:'s2',role:Role.STUDENT} as any,product)).generated).toBe(false);expect(calls).toHaveLength(6);
  } finally {global.fetch=oldFetch;jest.restoreAllMocks();for(const k of names){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
},60000);
