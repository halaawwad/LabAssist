/** Controlled provider responses; real PostgreSQL, model factory and headless lab. */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Database } from '../../src/database/database.service';
import { GeneratedCatalogService } from '../../src/generated-catalog/generated-catalog.service';
import { saveEvidenceSnapshot } from '../../src/generated-catalog/evidence-snapshot';
import { Role } from '../../src/common/security/identity';
import * as ai from '../../src/suggest/aiEngine';
import * as sources from '../../src/generated-catalog/technical-sources';

it('renders, corrects, validates, atomically saves and reuses a candidate',async()=>{
  if(!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const db=new Database(); await db.$connect();
  const oldKey=process.env.GEMINI_API_KEY,oldDir=process.env.COMPONENT_EVIDENCE_DIRECTORY,oldArtifacts=process.env.COMPONENT_CANDIDATE_DIRECTORY;
  process.env.GEMINI_API_KEY='offline-test-key'; process.env.COMPONENT_EVIDENCE_DIRECTORY=mkdtempSync(join(tmpdir(),'gen-evidence-')); process.env.COMPONENT_CANDIDATE_DIRECTORY=mkdtempSync(join(tmpdir(),'gen-candidates-'));
  try {
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'parts','Parts','Parts',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
    const name=`Maker X${randomUUID().replace(/-/g,'')}`;
    const image=readFileSync(resolve('../../docs/sprint6-offline-evidence/lm393-pinout-page5.png'));
    const snapshot=saveEvidenceSnapshot(name,{documents:[],pages:[{url:'https://example.test/product',title:'Fixture source',text:name,tier:'manufacturer'}],images:[{url:'https://example.test/image.png',mimeType:'image/png',data:image.toString('base64'),sha256:createHash('sha256').update(image).digest('hex')}]});
    const raw=JSON.parse(readFileSync(resolve('test/fixtures/compact-rich-geometry.json'),'utf8').replace(/^\uFEFF/,''));
    raw.pins=[{number:1,name:'SIG',kind:'digital',function:'Signal',source:0,position:[-18,1,0],size:[0.6,3,0.6],shape:'cylinder',terminalType:'header-pin',exit:'-y'}];
    raw.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3,count:3,step:[3,0,0]},{builder:'femaleHeader',part:4}];
    const assessment={identity:'MATCH',shape:'Compared',inventory:'Compared',placement:'Compared',connectors:'Compared',materials:'Compared',markings:'Compared',uncertainty:'Controlled fixture only'};
    const needs={...assessment,verdict:'NEEDS_CORRECTION',issues:[{severity:'major',description:'Missing resistor',evidence:'REFERENCE 1'}],corrections:[{action:'add',part:5,builder:'smd',valueJson:'{"type":"resistor","size":[2,0.6,1],"position":[8,1.9,-7],"color":"black"}',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'parent',valueJson:'0',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'anchor',valueJson:'"top"',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'position',valueJson:'[8,0,-7]',evidence:'REFERENCE 1'}]};
    const pass={...assessment,verdict:'PASS',issues:[],corrections:[]};
    const generateContent=jest.fn().mockResolvedValueOnce({text:JSON.stringify(raw),candidates:[{finishReason:'STOP'}]}).mockResolvedValueOnce({text:JSON.stringify(needs),candidates:[{finishReason:'STOP'}]}).mockResolvedValueOnce({text:JSON.stringify(pass),candidates:[{finishReason:'STOP'}]});
    jest.spyOn(ai,'createAiClient').mockReturnValue({models:{generateContent}} as any);
    const discover=jest.spyOn(sources,'findEvidence');
    const service=new GeneratedCatalogService(db),actor={id:randomUUID(),role:Role.STUDENT} as any;
    const result=await service.resolve(actor,name);
    expect(discover).not.toHaveBeenCalled();
    const rows=await db.$queryRaw<any[]>`SELECT m.definition FROM labassist_student.catalog_parts p JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version WHERE p.key=${result.key} AND m.sealed`;
    expect(rows[0].definition.verification).toBe('VISUALLY_VERIFIED');
    expect(rows[0].definition.visualReports).toHaveLength(2);
    expect(rows[0].definition.engineering.features.some((f:any)=>f.kind==='resistor' && f.positionMm.x===8)).toBe(true);
    expect(rows[0].definition.interactiveValidation).toMatchObject({terminalCount:1,rotations:4,serialized:true});
    expect((await service.resolve(actor,name)).generated).toBe(false);
    expect(generateContent).toHaveBeenCalledTimes(3);
    const rejectedName=`Maker X${randomUUID().replace(/-/g,'')}`;
    const rejectedSnapshot=saveEvidenceSnapshot(rejectedName,{documents:[],pages:[{url:'https://example.test/product',title:'Fixture source',text:rejectedName,tier:'manufacturer'}],images:[{url:'https://example.test/image.png',mimeType:'image/png',data:image.toString('base64'),sha256:createHash('sha256').update(image).digest('hex')}]});
    generateContent.mockResolvedValueOnce({text:JSON.stringify(raw),candidates:[{finishReason:'STOP'}]}).mockResolvedValueOnce({text:JSON.stringify({...pass,identity:'UNKNOWN',verdict:'INSUFFICIENT_EVIDENCE'}),candidates:[{finishReason:'STOP'}]});
    await expect(service.resolve(actor,rejectedName,rejectedSnapshot)).rejects.toThrow('insufficient evidence');
    const rejected=await db.$queryRaw<{count:bigint}[]>`SELECT count(*)::bigint AS count FROM labassist_student.catalog_parts WHERE name_en=${rejectedName}`;
    expect(Number(rejected[0]!.count)).toBe(0);
    expect(generateContent).toHaveBeenCalledTimes(5);
  } finally {
    jest.restoreAllMocks();
    if(oldKey===undefined) delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=oldKey;
    if(oldDir===undefined) delete process.env.COMPONENT_EVIDENCE_DIRECTORY;else process.env.COMPONENT_EVIDENCE_DIRECTORY=oldDir;
    if(oldArtifacts===undefined) delete process.env.COMPONENT_CANDIDATE_DIRECTORY;else process.env.COMPONENT_CANDIDATE_DIRECTORY=oldArtifacts;
    await db.$disconnect();
  }
},120000);
