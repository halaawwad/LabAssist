import { readFileSync } from 'fs';
import { resolve } from 'path';
import { createHash, randomUUID } from 'crypto';
import { Database } from '../../src/database/database.service';
import { GeneratedCatalogService } from '../../src/generated-catalog/generated-catalog.service';
import { Role } from '../../src/common/security/identity';
import * as ai from '../../src/suggest/aiEngine';
import * as discovery from '../../src/generated-catalog/technical-sources';
import * as pdf from '../../src/generated-catalog/pdf-evidence';
const fixture=readFileSync(resolve(__dirname,'../fixtures/compact-1n4007.json'),'utf8');
const actor={id:'student',role:Role.STUDENT} as any;
describe('real database generation transaction',()=>{
 const db=new Database(), service=new GeneratedCatalogService(db), old=process.env.GEMINI_API_KEY;
 const name=`Replay 1N4007 ${randomUUID()}`, key='generated-'+createHash('sha256').update(name.toLowerCase()).digest('hex').slice(0,40);
 let generate:jest.Mock;
 beforeAll(async()=>{
  if(!process.env.DATABASE_URL?.includes('labassist_generation_verify_test'))throw Error('Dedicated verification database required');
  await db.$connect();
  await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'parts','Parts','Parts',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
  await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition,physical_dimensions_mm) VALUES(${key},1,${name},${JSON.stringify({generated:true,generation:{extraction:'none',status:'APPROXIMATE'}})}::jsonb,'{}'::jsonb)`;
  await db.$executeRaw`UPDATE labassist_student.catalog_models SET sealed=true WHERE id=${key} AND version=1`;
  await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description) VALUES(${key},${key},1,'parts',${name},${name},'old placeholder')`;
 });
 beforeEach(()=>{
  process.env.GEMINI_API_KEY='test-only';generate=jest.fn();
  jest.spyOn(ai,'createAiClient').mockReturnValue({models:{generateContent:generate}} as any);
  jest.spyOn(discovery,'findEvidence').mockResolvedValue({documents:[],pages:[],images:[]} as any);
  jest.spyOn(pdf,'extractPdfSections').mockResolvedValue([]);
 });
 afterEach(()=>jest.restoreAllMocks());
 afterAll(async()=>{if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;await db.$disconnect();});
 it('retains diagnostics after rollback and retries a previously cached failure into a new version',async()=>{
  generate.mockResolvedValueOnce({text:'{invalid',candidates:[{finishReason:'STOP'}]});
  await expect(service.resolve(actor,name)).rejects.toThrow();
  let rows=await db.$queryRaw<any[]>`SELECT outcome,stage,diagnostics FROM labassist_student.component_generation_attempts WHERE requested_name=${name} ORDER BY started_at`;
  // Unparseable output degrades to best effort, which publishes nothing; the root cause stays recorded.
  expect(rows[0]).toMatchObject({outcome:'FAILED',stage:'best-effort',diagnostics:{geminiCalled:true,rawResponse:'{invalid',parsing:{ok:false},degradation:{stage:'json-parsing'}}});
  let parts=await db.$queryRaw<any[]>`SELECT model_version FROM labassist_student.catalog_parts WHERE key=${key}`;
  expect(parts[0].model_version).toBe(1);
  generate.mockResolvedValueOnce({text:fixture,candidates:[{finishReason:'STOP'}]});
  const result=await service.resolve(actor,name);expect(result).toMatchObject({key,generated:true});
  parts=await db.$queryRaw<any[]>`SELECT model_version FROM labassist_student.catalog_parts WHERE key=${key}`;
  expect(parts[0].model_version).toBe(2);
  const models=await db.$queryRaw<any[]>`SELECT version,definition FROM labassist_student.catalog_models WHERE id=${key} ORDER BY version`;
  expect(models.map(m=>m.version)).toEqual([1,2]);expect(models[1].definition.engineering.features.length).toBeGreaterThan(1);
  rows=await db.$queryRaw<any[]>`SELECT outcome,stage,diagnostics FROM labassist_student.component_generation_attempts WHERE requested_name=${name} ORDER BY started_at`;
  expect(rows[1]).toMatchObject({outcome:'GENERATED',diagnostics:{geminiCalled:true,finishReason:'STOP',parsing:{ok:true}}});
  expect(rows[1].diagnostics.normalizedGeometry).toEqual(models[1].definition.engineering);
 });
});
