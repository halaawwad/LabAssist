import { readFileSync } from 'fs';
import { resolve } from 'path';
import { GeneratedCatalogService } from '../../src/generated-catalog/generated-catalog.service';
import { Role } from '../../src/common/security/identity';
import * as ai from '../../src/suggest/aiEngine';
import * as discovery from '../../src/generated-catalog/technical-sources';
import * as pdf from '../../src/generated-catalog/pdf-evidence';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createHash } from 'crypto';
import { saveEvidenceSnapshot } from '../../src/generated-catalog/evidence-snapshot';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
const saved = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/compact-1n4007.json'), 'utf8'));
saved.buildPlan = [{builder:'body',part:0},{builder:'cylinder',part:1},{builder:'cylinder',part:2},{builder:'ring',part:3}];
const fixture = JSON.stringify(saved);
const actor = { id: 'student', role: Role.STUDENT } as any;
describe('production generation diagnostics', () => {
 const old = process.env.GEMINI_API_KEY;
 let calls: {sql:string; args:any[]}[], output: jest.Mock, placeholder:boolean, service:GeneratedCatalogService;
 beforeEach(() => {
  process.env.GEMINI_API_KEY='test-only'; calls=[]; placeholder=false;
  const execute=jest.fn(async (s:TemplateStringsArray,...args:any[])=>{calls.push({sql:s.join('?'),args});return 1;});
  const tx={$executeRaw:execute,$queryRaw:jest.fn(async(s:TemplateStringsArray)=>s.join('?').includes('next_version') && placeholder ? [{key:'old',placeholder:true,next_version:2}] : [])};
  service=new GeneratedCatalogService({$executeRaw:execute,$transaction:async(fn:any)=>fn(tx)} as any);
  jest.spyOn(discovery,'findEvidence').mockResolvedValue({documents:[],pages:[{url:'https://example.org/product',title:'Product',text:'description',tier:'other'}],images:[]} as any);
  jest.spyOn(pdf,'extractPdfSections').mockResolvedValue([]); output=jest.fn();
  jest.spyOn(ai,'createAiClient').mockReturnValue({models:{generateContent:output}} as any);
  const view='iVBORw0KGgo='; jest.spyOn(renderer,'renderCandidate').mockResolvedValue({top:view,bottom:view,front:view,rear:view,left:view,right:view,perspective:view} as any);
 });
 afterEach(()=>{if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;jest.restoreAllMocks();});
 const diag=()=>{const row=calls.filter(c=>c.sql.includes('UPDATE labassist_student.component_generation_attempts')).pop()!;return {outcome:row.args[0],stage:row.args[1],data:JSON.parse(row.args[2])};};
 const models=()=>calls.filter(c=>c.sql.includes('INSERT INTO labassist_student.catalog_models'));
 const published=()=>JSON.parse(models().pop()!.args[3]);
 // Best effort: a labelled model is published; it never claims verification it has not earned.
 // Never a featureless placeholder: an unmodellable component is reported as failed and nothing is published.
 const noPlaceholder=()=>expect(models()).toHaveLength(0);
 const failed=/no placeholder was published/;
 const partial=()=>{const m=published();expect(m.verification).toBe('PARTIALLY_VERIFIED');expect(m.engineering.terminals.every((t:any)=>!t.wireable)).toBe(true);expect(m.generation.missingInformation.join(' ')).toContain('Partially verified model');return m;};
 it('stops after discovery fails without calling Gemini or inserting a model',async()=>{
  jest.mocked(discovery.findEvidence).mockRejectedValue(new Error('search unavailable'));
  await expect(service.resolve(actor,'1N4007')).rejects.toThrow(failed);
  expect(output).not.toHaveBeenCalled(); noPlaceholder();
  expect(diag()).toMatchObject({outcome:'FAILED',stage:'best-effort',data:{geminiCalled:false,discoveryError:{reason:'error'},degradation:{stage:'discovery'}}});
 });
 it('publishes the extracted model as partially verified when no reference photograph exists',async()=>{
  output.mockResolvedValue({text:fixture,candidates:[{finishReason:'STOP'}]});
  await expect(service.resolve(actor,'1N4007')).resolves.toMatchObject({generated:true});
  const d=diag(); expect(models()).toHaveLength(1); const m=partial();
  expect(m.engineering.bodies[0].shape).toBe('cylinder'); expect(m.generation.missingInformation.join(' ')).toContain('No product photograph is available');
  expect(d.data.normalizedGeometry.features.length).toBeGreaterThan(1); expect(d.data.normalizedGeometry.bodies[0].shape).toBe('cylinder');
  expect(d.outcome).toBe('GENERATED'); expect(d.data.degradation.stage).toBe('visual-verification'); expect(d.data).toMatchObject({geminiCalled:true,rawResponse:fixture,finishReason:'STOP',parsing:{ok:true},references:[{url:'https://example.org/product'}]});
  // One extraction and the two pin-mapping readings; no review is requested without a photograph.
  expect(output).toHaveBeenCalledTimes(3);
  expect(d.data.normalizedGeometry.buildPlan.map((op:any)=>op.builder)).toEqual(['body','cylinder','cylinder','ring']);
  expect(output.mock.calls[0]![0].config.systemInstruction).toContain('Approved builder reference');
  expect(d.data.request).toMatchObject({schemaVersion:'labassist.compact-component/4',builderReferenceVersion:'noor-builders/2',systemPrompt:output.mock.calls[0]![0].config.systemInstruction});
  expect(d.data.request.responseSchema.properties.buildPlan).toBeDefined();
  expect(d.data.request.userParts[0].text).toContain('1N4007');
  expect(JSON.stringify(d.data.request)).not.toContain('test-only');
 });
 it('uses the reviewed image bytes without repeating discovery or PDF extraction',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'reviewed-generation-')); process.env.COMPONENT_EVIDENCE_DIRECTORY=dir;
  try {
   const image=Buffer.from('reviewed-image-bytes');
   const id=saveEvidenceSnapshot('1N4007',{documents:[],pages:[],pdfSections:[],images:[{url:'https://example.org/photo',mimeType:'image/jpeg',data:image.toString('base64'),sha256:createHash('sha256').update(image).digest('hex')}]});
   output.mockResolvedValue({text:'{broken',candidates:[{finishReason:'STOP'}]});
   await expect(service.resolve(actor,'1N4007',id)).rejects.toThrow(failed); noPlaceholder();
   expect(discovery.findEvidence).not.toHaveBeenCalled(); expect(pdf.extractPdfSections).not.toHaveBeenCalled();
   const request=output.mock.calls[0]![0];
   expect(JSON.stringify(request.contents)).toContain(image.toString('base64'));
   expect(diag().data.evidenceSnapshotId).toBe(id); expect(output).toHaveBeenCalledTimes(1);
  } finally { delete process.env.COMPONENT_EVIDENCE_DIRECTORY; rmSync(dir,{recursive:true,force:true}); }
 });
 it('reuses saved evidence after a failed provider request without another search',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'failed-generation-'));process.env.COMPONENT_EVIDENCE_DIRECTORY=dir;
  try {
   const image=Buffer.from('fixture photograph');
   jest.mocked(discovery.findEvidence).mockResolvedValue({documents:[],pages:[{url:'https://example.org/product',title:'Product',text:'Maker X123',tier:'manufacturer'}],images:[{url:'https://example.org/photo',mimeType:'image/jpeg',data:image.toString('base64'),sha256:createHash('sha256').update(image).digest('hex')}]} as any);
   output.mockResolvedValue({text:'{broken',candidates:[{finishReason:'STOP'}]});
   await expect(service.resolve(actor,'Maker X123')).rejects.toThrow(failed); noPlaceholder();
   const snapshot=diag().data.evidenceSnapshotId;
   // Nothing was published: the next request tries again, reusing the saved evidence.
   await expect(service.resolve(actor,'Maker X123')).rejects.toThrow(failed); noPlaceholder();
   expect(diag().data.evidenceSnapshotId).toBe(snapshot);expect(discovery.findEvidence).toHaveBeenCalledTimes(1);expect(output).toHaveBeenCalledTimes(2);noPlaceholder();
  } finally {delete process.env.COMPONENT_EVIDENCE_DIRECTORY;rmSync(dir,{recursive:true,force:true});}
 });
 it('retains detailed compact response diagnostics and publishes partially verified geometry without a photograph',async()=>{
  const raw=JSON.parse(readFileSync(resolve(__dirname,'../fixtures/compact-rich-geometry.json'),'utf8').replace(/^\uFEFF/,''));
  raw.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3,count:3,step:[3,0,0]},{builder:'femaleHeader',part:4}];
  const rich=JSON.stringify(raw);
  output.mockResolvedValue({text:rich,candidates:[{finishReason:'STOP'}]});
  await expect(service.resolve(actor,'Maker MOD123')).resolves.toMatchObject({generated:true});
  const engineering=diag().data.normalizedGeometry; expect(models()).toHaveLength(1); expect(partial().engineering.bodies[0].cutouts).toHaveLength(1);
  expect(engineering.bodies[0].cutouts).toHaveLength(1);
  expect(engineering.features.find((f:any)=>f.kind==='cable').pathMm).toHaveLength(3);
  expect(engineering.features.find((f:any)=>f.kind==='socket').array.rows).toBe(2);
  expect(diag().data.normalizedGeometry).toEqual(engineering);
  expect(output).toHaveBeenCalledTimes(3);
 });
 it('redacts configured API keys from all persisted request diagnostics',async()=>{
  jest.mocked(discovery.findEvidence).mockResolvedValue({documents:[],pages:[{url:'https://example.org/product?key=test-only',title:'Product',text:'source mentions test-only',tier:'other'}],images:[]} as any);
  output.mockResolvedValue({text:fixture,candidates:[{finishReason:'STOP'}]});
  await expect(service.resolve(actor,'1N4007')).rejects.toThrow('Evidence contains a credential');
  expect(JSON.stringify(diag().data)).not.toContain('test-only');
  expect(models()).toHaveLength(0);
  let request:any;
  await (service as any).extractOnce('1N4007',{documents:[],pages:[{url:'https://example.org/product?key=test-only',title:'Product',text:'source mentions test-only',tier:'other'}],images:[]},'test-only','gemini-2.5-flash',5000,{models:{generateContent:output}},(event:string,data:any)=>{if(event==='request')request=data;});
  expect(JSON.stringify(request)).not.toContain('test-only');
  expect(request.userParts.some((part:any)=>part.text?.includes('[redacted]'))).toBe(true);
 });
 it.each([
  ['API error',()=>Promise.reject(new TypeError('network unavailable')),'gemini'],
  ['invalid JSON',()=>Promise.resolve({text:'{broken',candidates:[{finishReason:'STOP'}]}),'json-parsing'],
  ['missing geometry',()=>Promise.resolve({text:'{"size":[40,10,30],"parts":[]}',candidates:[{finishReason:'STOP'}]}),'geometry-normalization'],
  ['meaningless box',()=>Promise.resolve({text:'{"parts":[{"type":"body","shape":"box","size":[40,10,30]}]}',candidates:[{finishReason:'STOP'}]}),'geometry-normalization'],
  ['truncated',()=>Promise.resolve({text:'{}',candidates:[{finishReason:'MAX_TOKENS'}]}),'response'],
 ])('publishes nothing, never a verified model or a placeholder, after %s',async(_label,response,stage)=>{
  output.mockImplementation(response); await expect(service.resolve(actor,'1N4007')).rejects.toThrow(failed); noPlaceholder();
  const d=diag(); expect(d.outcome).toBe('FAILED');expect(d.data.degradation.stage).toBe(stage);expect(d.data.geminiCalled).toBe(true);expect(d.data.degradation.reason).toBeTruthy();expect(output).toHaveBeenCalledTimes(1);
  if(stage==='gemini')expect(d.data.apiError.reason).toBe('network');
  if(stage==='json-parsing')expect(d.data.parsing.ok).toBe(false);
  if(stage==='response')expect(d.data.finishReason).toBe('MAX_TOKENS');
 });
 it('upgrades a cached placeholder to a partially verified model without deleting anything',async()=>{
  placeholder=true;output.mockResolvedValue({text:fixture,candidates:[{finishReason:'STOP'}]});await expect(service.resolve(actor,'1N4007')).resolves.toMatchObject({generated:true});
  expect(models()).toHaveLength(1);partial();expect(models()[0]!.args[1]).toBe(2);expect(calls.some(c=>c.sql.includes('UPDATE labassist_student.catalog_parts SET model_version'))).toBe(true);
  expect(calls.some(c=>/DELETE FROM labassist_student.catalog/.test(c.sql))).toBe(false);
 });
});
