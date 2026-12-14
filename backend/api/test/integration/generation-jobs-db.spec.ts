import { randomUUID } from 'node:crypto';
import { Database } from '../../src/database/database.service';
import { GenerationJobsService } from '../../src/generated-catalog/generation-jobs.service';
import { Role } from '../../src/common/security/identity';
import { identityOf } from '../../src/generated-catalog/identity-registry';
import { normalizedIdentity } from '../../src/generated-catalog/catalog-identity';
import * as argon2 from 'argon2';

it('deduplicates concurrent requests and preserves each requester access',async()=>{
  if(!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const db=new Database(); await db.$connect();
  let release!:()=>void;
  const paused=new Promise<void>(resolve=>{release=resolve;});
  const resolve=jest.fn(async()=>{await paused;return {key:'existing-fixture',generated:false};});
  const jobs=new GenerationJobsService(db,{resolve} as any);
  const actor1={id:randomUUID(),role:Role.STUDENT} as any,actor2={id:randomUUID(),role:Role.STUDENT} as any;
  try {
    const number1=String(Math.floor(10000000+Math.random()*89999999));
    const number2=String(Math.floor(10000000+Math.random()*89999999));
    let heads=await db.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.accounts WHERE role='DEPARTMENT_HEAD' AND status='ACTIVE' LIMIT 1`;
    if(!heads.length) {const password=await argon2.hash(randomUUID());heads=await db.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Generation test head','generation-test-head@najah.edu','0','ACTIVE',${password},now()) RETURNING id`;}
    for(const [actor,number] of [[actor1,number1],[actor2,number2]] as const) await db.$executeRaw`INSERT INTO labassist_student.accounts(id,role,full_name,university_number,email,created_by) VALUES(${actor.id}::uuid,'STUDENT','Generation test',${number},${'s'+number+'@stu.najah.edu'},${heads[0]!.id}::uuid)`;
    const name=`Maker A${randomUUID().replace(/-/g,'')}`;
    const [a,b]=await Promise.all([jobs.enqueue(actor1,name),jobs.enqueue(actor2,name)]);
    expect(a.jobId).toBe(b.jobId);
    expect((await jobs.get(actor1,a.jobId)).id).toBe(a.jobId);
    expect((await jobs.get(actor2,a.jobId)).id).toBe(a.jobId);
    await expect(jobs.get({id:randomUUID(),role:Role.STUDENT} as any,a.jobId)).rejects.toThrow('not found');
    release();
    for(let i=0;i<50;i++){if((await jobs.get(actor1,a.jobId)).state==='COMPLETED')break;await new Promise(r=>setTimeout(r,20));}
    expect(await jobs.get(actor1,a.jobId)).toMatchObject({state:'COMPLETED',key:'existing-fixture',generated:false});
    expect(resolve).toHaveBeenCalledTimes(1);
    const notices=await db.$queryRaw<{recipient_id:string}[]>`SELECT i.recipient_id FROM labassist_student.notification_inbox i JOIN labassist_student.notification_events e ON e.id=i.event_id WHERE e.component_generation_job_id=${a.jobId}::uuid`;
    expect(notices.map(n=>n.recipient_id).sort()).toEqual([actor1.id,actor2.id].sort());
    let releaseVariants!:()=>void;const variantsPaused=new Promise<void>(r=>{releaseVariants=r;});
    resolve.mockImplementation(async()=>{await variantsPaused;return {key:'variant-fixture',generated:false};});
    const model=`ZQ${randomUUID().replace(/-/g,'')}`;
    try {
      const variants=await Promise.all([jobs.enqueue(actor1,`Acme ${model} chip`),jobs.enqueue(actor2,`Acme ${model} module`),jobs.enqueue(actor1,`Other ${model} chip`),jobs.enqueue(actor1,`Acme ${model} DIP-8`),jobs.enqueue(actor1,`Acme ${model} SOIC-8`)]);
      expect(new Set(variants.map(v=>v.jobId)).size).toBe(5);
      releaseVariants();
      for(let i=0;i<150;i++){
        await (jobs as any).work();
        const states=await Promise.all(variants.map(v=>jobs.get(v===variants[1]?actor2:actor1,v.jobId)));
        if(states.every(s=>s.state==='COMPLETED'))break;
        await new Promise(r=>setTimeout(r,20));
      }
      for(const [index,variant] of variants.entries()) expect((await jobs.get(index===1?actor2:actor1,variant.jobId)).state).toBe('COMPLETED');
    } finally {releaseVariants();}
  } finally {release();await db.$disconnect();}
},30000);

it.each(['registry', 'normalized name'])('carries a legacy %s failed job checkpoint into the next job',async(keyFormat)=>{
  if(!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const db=new Database();await db.$connect();let release!:()=>void;const paused=new Promise<void>(r=>{release=r;});
  const jobs=new GenerationJobsService(db,{resolve:jest.fn(async()=>{await paused;return {key:'fixture',generated:false};})} as any);
  const actor={id:randomUUID(),role:Role.STUDENT} as any,name=`Maker X${randomUUID().replace(/-/g,'')}`,previous=randomUUID(),snapshot='a'.repeat(64),checkpoint={evidenceSnapshotId:snapshot,initialRaw:{parts:[]},reports:[{verdict:'NEEDS_CORRECTION'}]};
  try {
    const legacyKey=keyFormat==='registry'?identityOf(name).canonical:normalizedIdentity(name);
    await db.$executeRaw`INSERT INTO labassist_student.component_generation_jobs(id,identity_key,requested_name,evidence_snapshot_id,checkpoint,requested_by,state,stage) VALUES(${previous}::uuid,${legacyKey},${name},${snapshot},${JSON.stringify(checkpoint)}::jsonb,${actor.id}::uuid,'FAILED','failed')`;
    const result=await jobs.enqueue(actor,name);
    const rows=await db.$queryRaw<any[]>`SELECT checkpoint,evidence_snapshot_id,provider_requests FROM labassist_student.component_generation_jobs WHERE id=${result.jobId}::uuid`;
    expect(rows[0].checkpoint).toEqual(checkpoint);expect(rows[0].evidence_snapshot_id).toBe(snapshot);expect(rows[0].provider_requests).toBe(0);
  } finally {release();await new Promise(r=>setTimeout(r,100));await db.$disconnect();}
},30000);

it('reuses evidence but re-extracts after a terminal-free failed checkpoint',async()=>{
  if(!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const db=new Database();await db.$connect();let release!:()=>void;const paused=new Promise<void>(r=>{release=r;});
  const jobs=new GenerationJobsService(db,{resolve:jest.fn(async()=>{await paused;return {key:'fixture',generated:false};})} as any);
  const actor={id:randomUUID(),role:Role.STUDENT} as any,name=`Maker X${randomUUID().replace(/-/g,'')}`,previous=randomUUID(),snapshot='b'.repeat(64);
  const checkpoint={evidenceSnapshotId:snapshot,info:{engineering:{terminals:[]}},initialRaw:{parts:[]},reports:[]};
  try {
    await db.$executeRaw`INSERT INTO labassist_student.component_generation_jobs(id,identity_key,requested_name,evidence_snapshot_id,checkpoint,requested_by,state,stage) VALUES(${previous}::uuid,${identityOf(name).canonical},${name},${snapshot},${JSON.stringify(checkpoint)}::jsonb,${actor.id}::uuid,'FAILED','failed')`;
    const result=await jobs.enqueue(actor,name);
    const rows=await db.$queryRaw<any[]>`SELECT checkpoint,evidence_snapshot_id,provider_requests FROM labassist_student.component_generation_jobs WHERE id=${result.jobId}::uuid`;
    expect(rows[0]).toMatchObject({checkpoint:null,evidence_snapshot_id:snapshot,provider_requests:0});
  } finally {release();await new Promise(r=>setTimeout(r,100));await db.$disconnect();}
},30000);

it('does not transfer an older checkpoint to a different physical variant',async()=>{
  if(!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const db=new Database();await db.$connect();let release!:()=>void;const paused=new Promise<void>(r=>{release=r;});
  const jobs=new GenerationJobsService(db,{resolve:jest.fn(async()=>{await paused;return {key:'fixture',generated:false};})} as any);
  const actor={id:randomUUID(),role:Role.STUDENT} as any,model=`ZQ${randomUUID().replace(/-/g,'')}`,previous=randomUUID();
  const oldName=`Acme ${model} chip`,newName=`Acme ${model} module`,snapshot='c'.repeat(64),checkpoint={evidenceSnapshotId:snapshot,initialRaw:{parts:[]}};
  try {
    await db.$executeRaw`INSERT INTO labassist_student.component_generation_jobs(id,identity_key,requested_name,evidence_snapshot_id,checkpoint,requested_by,state,stage) VALUES(${previous}::uuid,${identityOf(oldName).canonical},${oldName},${snapshot},${JSON.stringify(checkpoint)}::jsonb,${actor.id}::uuid,'FAILED','failed')`;
    const result=await jobs.enqueue(actor,newName);
    const rows=await db.$queryRaw<any[]>`SELECT checkpoint,evidence_snapshot_id FROM labassist_student.component_generation_jobs WHERE id=${result.jobId}::uuid`;
    expect(rows[0]).toMatchObject({checkpoint:null,evidence_snapshot_id:null});
  } finally {release();await new Promise(r=>setTimeout(r,100));await db.$disconnect();}
},30000);
