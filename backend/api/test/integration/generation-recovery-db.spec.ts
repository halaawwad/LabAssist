/** Exercise persisted extraction and request counters across an interrupted worker. */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Database } from '../../src/database/database.service';
import { GeneratedCatalogService } from '../../src/generated-catalog/generated-catalog.service';
import { saveEvidenceSnapshot } from '../../src/generated-catalog/evidence-snapshot';
import { normalizedIdentity } from '../../src/generated-catalog/catalog-identity';
import { Role } from '../../src/common/security/identity';
import * as ai from '../../src/suggest/aiEngine';
import * as sources from '../../src/generated-catalog/technical-sources';

it('resumes visual review after interruption without discovery or repeated extraction',async()=>{
  if(!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const db=new Database(); await db.$connect();
  const oldKey=process.env.GEMINI_API_KEY,oldDir=process.env.COMPONENT_EVIDENCE_DIRECTORY;
  process.env.GEMINI_API_KEY='offline-recovery';process.env.COMPONENT_EVIDENCE_DIRECTORY=mkdtempSync(join(tmpdir(),'gen-recovery-'));
  try {
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'parts','Parts','Parts',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
    const name=`Maker X${randomUUID().replace(/-/g,'')}`, id=randomUUID(),token=randomUUID(),actor={id:randomUUID(),role:Role.STUDENT} as any;
    const image=readFileSync(resolve('../../docs/sprint6-offline-evidence/lm393-pinout-page5.png'));
    const snapshot=saveEvidenceSnapshot(name,{documents:[],pages:[{url:'https://example.test/product',title:'Fixture',text:name,tier:'manufacturer'}],images:[{url:'https://example.test/image.png',mimeType:'image/png',data:image.toString('base64'),sha256:createHash('sha256').update(image).digest('hex')}]});
    await db.$executeRaw`INSERT INTO labassist_student.component_generation_jobs(id,identity_key,requested_name,requested_by,state,stage,worker_token) VALUES(${id}::uuid,${normalizedIdentity(name)},${name},${actor.id}::uuid,'RUNNING','queued',${token}::uuid)`;
    const raw=JSON.parse(readFileSync(resolve('test/fixtures/compact-rich-geometry.json'),'utf8').replace(/^\uFEFF/,''));
    raw.pins=[{number:1,name:'SIG',kind:'digital',function:'Signal',source:0,position:[-18,1,0],size:[0.6,3,0.6],shape:'cylinder',terminalType:'header-pin',exit:'-y'}];
    raw.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3,count:3,step:[3,0,0]},{builder:'femaleHeader',part:4}];
    const pass={identity:'MATCH',shape:'Compared',inventory:'Compared',placement:'Compared',connectors:'Compared',materials:'Compared',markings:'Compared',uncertainty:'Controlled fixture',verdict:'PASS',issues:[],corrections:[]};
    const needs={...pass,verdict:'NEEDS_CORRECTION',issues:[{severity:'major',description:'Missing resistor',evidence:'REFERENCE 1'}],corrections:[{action:'add',part:5,builder:'smd',valueJson:'{"type":"resistor","size":[2,0.6,1],"position":[8,1.9,-7],"color":"black"}',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'parent',valueJson:'0',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'anchor',valueJson:'"top"',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'position',valueJson:'[8,0,-7]',evidence:'REFERENCE 1'}]};
    const send=jest.fn().mockResolvedValueOnce({text:JSON.stringify(raw),candidates:[{finishReason:'STOP'}]}).mockResolvedValueOnce({text:JSON.stringify(needs),candidates:[{finishReason:'STOP'}]}).mockRejectedValueOnce({status:503}).mockResolvedValueOnce({text:JSON.stringify(pass),candidates:[{finishReason:'STOP'}]});
    jest.spyOn(ai,'createAiClient').mockReturnValue({models:{generateContent:send}} as any);
    const discover=jest.spyOn(sources,'findEvidence');
    const service=new GeneratedCatalogService(db);
    await expect(service.resolve(actor,name,snapshot,async stage=>{if(stage==='provider-retry-2')throw new Error('simulated worker interruption');},{id,workerToken:token})).rejects.toThrow();
    const before=await db.$queryRaw<any[]>`SELECT provider_not_before,provider_requests,checkpoint FROM labassist_student.component_generation_jobs WHERE id=${id}::uuid`;
    expect(before[0].provider_not_before).not.toBeNull();expect(before[0].provider_requests).toBe(3);expect(before[0].checkpoint.reports).toHaveLength(1);expect(before[0].checkpoint.reviewRaw.parts).toHaveLength(6);
    const next=randomUUID(); await db.$executeRaw`UPDATE labassist_student.component_generation_jobs SET worker_token=${next}::uuid WHERE id=${id}::uuid`;
    const result=await service.resolve(actor,name,undefined,undefined,{id,workerToken:next});
    expect(result.generated).toBe(true); expect(send).toHaveBeenCalledTimes(4); expect(discover).not.toHaveBeenCalled();
    const rows=await db.$queryRaw<any[]>`SELECT provider_requests,provider_operations,checkpoint FROM labassist_student.component_generation_jobs WHERE id=${id}::uuid`;
    expect(rows[0].provider_requests).toBe(4);expect(rows[0].provider_operations.extraction).toBe(1);expect(Object.values(rows[0].provider_operations).sort()).toEqual([1,1,2]);
    expect(rows[0].checkpoint.evidenceSnapshotId).toBe(snapshot);
    await db.$executeRaw`UPDATE labassist_student.component_generation_jobs SET state='COMPLETED',stage='completed' WHERE id=${id}::uuid`;
  } finally {jest.restoreAllMocks(); if(oldKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=oldKey;if(oldDir===undefined)delete process.env.COMPONENT_EVIDENCE_DIRECTORY;else process.env.COMPONENT_EVIDENCE_DIRECTORY=oldDir;await db.$disconnect();}
},120000);
