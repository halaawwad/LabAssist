import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../database/database.service';
import { Role, type Actor } from '../common/security/identity';
import { cleanPartName } from './aipm-component';
import { normalizedIdentity } from './catalog-identity';
import { generationIdentityKey, identityOf, reconcileCatalogIdentities } from './identity-registry';
import { GeneratedCatalogService } from './generated-catalog.service';

type Job = {id:string;requestedName:string;evidenceSnapshotId:string|null;requestedBy:string;workerToken:string};
@Injectable()
export class GenerationJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger=new Logger(GenerationJobsService.name);
  private timer?:NodeJS.Timeout;
  private busy=false;
  constructor(private readonly db:Database,private readonly generation:GeneratedCatalogService) {}
  onModuleInit() {
    // Register existing parts in the unified identity registry; duplicates are linked, never deleted.
    void reconcileCatalogIdentities(this.db).then(result => { if (result.linked.length || result.registered) this.logger.log({event:'catalog-identity-reconcile', ...result}); }, error => this.logger.warn({event:'catalog-identity-reconcile', outcome:'error', message:error instanceof Error ? error.message : String(error)}));
    this.timer=setInterval(()=>void this.work(),3000); this.timer.unref(); void this.work();
  }
  onModuleDestroy() { if(this.timer) clearInterval(this.timer); }
  async enqueue(actor:Actor,input:string,evidenceSnapshotId?:string) {
    if(actor.role!==Role.STUDENT) throw new ForbiddenException('A student session is required.');
    const name=cleanPartName(input).normalize('NFKC');
    if(name.length<2 || name.length>120 || /https?:\/\/|www\.|\.pdf\b/i.test(name)) throw new BadRequestException('Enter a component identity of 2–120 characters without a URL.');
    // Jobs are keyed by canonical identity, so aliases of one component share one active job.
    const identity=identityOf(name), id=randomUUID(), normalized=generationIdentityKey(identity);
    const jobId=await this.db.$transaction(async tx=>{
      const previous=await tx.$queryRaw<{evidence_snapshot_id:string|null;checkpoint:unknown}[]>`SELECT evidence_snapshot_id,checkpoint FROM labassist_student.component_generation_jobs WHERE (identity_key=${normalized} OR (identity_key IN (${identity.canonical},${normalizedIdentity(name)}) AND lower(btrim(requested_name))=lower(btrim(${name})))) AND state='FAILED' AND checkpoint IS NOT NULL ORDER BY updated_at DESC LIMIT 1`;
      const resume=previous[0];
      // The interactive acceptance gate requires physical terminals. A visual
      // correction cannot add them, so re-extract instead of replaying a known
      // terminal-free checkpoint forever; keep the validated evidence snapshot.
      const terminals=(resume?.checkpoint as any)?.info?.engineering?.terminals;
      const terminalFree=Array.isArray(terminals) && terminals.length===0;
      const sameEvidence=!evidenceSnapshotId || evidenceSnapshotId===resume?.evidence_snapshot_id;
      const useResume=!!resume && sameEvidence && !terminalFree;
      const snapshot=evidenceSnapshotId ?? (sameEvidence ? resume?.evidence_snapshot_id : null) ?? null;
      const saved=useResume ? JSON.stringify(resume!.checkpoint) : null;
      const rows=await tx.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.component_generation_jobs(id,identity_key,requested_name,evidence_snapshot_id,checkpoint,requested_by,state,stage) VALUES(${id}::uuid,${normalized},${name},${snapshot},${saved}::jsonb,${actor.id}::uuid,'QUEUED','queued') ON CONFLICT (identity_key) WHERE state IN ('QUEUED','RUNNING') DO UPDATE SET updated_at=labassist_student.component_generation_jobs.updated_at RETURNING id`;
      await tx.$executeRaw`INSERT INTO labassist_student.component_generation_job_requesters(job_id,account_id) VALUES(${rows[0]!.id}::uuid,${actor.id}::uuid) ON CONFLICT DO NOTHING`;
      return rows[0]!.id;
    });
    void this.work();
    return {jobId};
  }
  async get(actor:Actor,id:string) {
    if(actor.role!==Role.STUDENT) throw new ForbiddenException('A student session is required.');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new NotFoundException('Generation job not found.');
    const rows=await this.db.$queryRaw<any[]>`SELECT j.id,j.state,j.stage,j.result_key AS "key",j.generated,j.error,j.updated_at AS "updatedAt" FROM labassist_student.component_generation_jobs j JOIN labassist_student.component_generation_job_requesters r ON r.job_id=j.id WHERE j.id=${id}::uuid AND r.account_id=${actor.id}::uuid`;
    if(!rows.length) throw new NotFoundException('Generation job not found.');
    return rows[0];
  }
  private async work() {
    if(this.busy) return; this.busy=true;
    // Opt-in for supervised paid runs: an interrupted job is failed, never started again automatically.
    const maxRuns=process.env.COMPONENT_GENERATION_SINGLE_EXECUTION==='1'?1:2;
    try {
      const expired=await this.db.$queryRaw<Job[]>`SELECT id,requested_name AS "requestedName",evidence_snapshot_id AS "evidenceSnapshotId",requested_by AS "requestedBy",worker_token AS "workerToken" FROM labassist_student.component_generation_jobs WHERE state='RUNNING' AND lease_until<now() AND execution_count>=${maxRuns}::int ORDER BY created_at LIMIT 1`;
      if(expired[0]) { await this.finish(expired[0],expired[0].workerToken,'FAILED',null,null,'Generation was interrupted repeatedly. Please request it again.'); return; }
      const token=randomUUID();
      const jobs=await this.db.$queryRaw<Job[]>`UPDATE labassist_student.component_generation_jobs SET state='RUNNING',worker_token=${token}::uuid,execution_count=execution_count+1,lease_until=now()+interval '5 minutes',updated_at=now() WHERE id=(SELECT id FROM labassist_student.component_generation_jobs WHERE execution_count<${maxRuns}::int AND (state='QUEUED' OR (state='RUNNING' AND lease_until<now())) ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,requested_name AS "requestedName",evidence_snapshot_id AS "evidenceSnapshotId",requested_by AS "requestedBy",worker_token AS "workerToken"`;
      const job=jobs[0]; if(!job) return;
      try {
        const result=await this.generation.resolve({id:job.requestedBy,role:Role.STUDENT} as Actor,job.requestedName,job.evidenceSnapshotId??undefined,async stage=>{
          await this.db.$executeRaw`UPDATE labassist_student.component_generation_jobs SET stage=${stage},updated_at=now(),lease_until=greatest(lease_until,now()+interval '5 minutes') WHERE id=${job.id}::uuid AND worker_token=${token}::uuid AND state='RUNNING'`;
        }, {id:job.id,workerToken:token});
        await this.finish(job,token,'COMPLETED',result.key,result.generated,null);
      } catch(error) {
        const safeMessages=new Set(['The AI provider quota is exhausted. Contact the lab administrator.','The AI service is busy right now. Please try again in a minute.','Component generation took too long or the AI service is unavailable. Please try again.','Component generation is not available right now. Please contact the lab administrator.','Component information could not be validated. Check the exact identity and try again.','Provider request budget exhausted or job lease lost.']);
        const message=error instanceof HttpException && (error.getStatus()<500 || safeMessages.has(error.message)) ? error.message.slice(0,500) : error instanceof Error && /geometry validation|Candidate validation failed/i.test(error.message) ? 'The generated geometry did not pass validation. Please try again.' : 'Component generation could not be completed. Please try again or contact the lab administrator.';
        await this.finish(job,token,'FAILED',null,null,message);
      }
    } catch(error) { this.logger.error('Generation job worker failed',error instanceof Error ? error.message : String(error)); }
    finally {this.busy=false;}
  }
  private async finish(job:Job,token:string,state:'COMPLETED'|'FAILED',key:string|null,generated:boolean|null,error:string|null) {
    await this.db.$transaction(async tx=>{
      const count=await tx.$executeRaw`UPDATE labassist_student.component_generation_jobs SET state=${state},stage=${state==='COMPLETED'?'completed':'failed'},result_key=${key},generated=${generated},error=${error},lease_until=NULL,updated_at=now() WHERE id=${job.id}::uuid AND worker_token=${token}::uuid AND state='RUNNING'`;
      if(!count) return;
      const data=JSON.stringify({jobId:job.id,key,state,message:state==='COMPLETED'?`Component ${job.requestedName} is ready.`:`Component ${job.requestedName} could not be generated.`});
      const event=await tx.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.notification_events(event_key,kind,actor_id,component_generation_job_id,data) SELECT ${'component-generation:'+job.id},'COMPONENT_GENERATION',${job.requestedBy}::uuid,${job.id}::uuid,${data}::jsonb WHERE EXISTS(SELECT 1 FROM labassist_student.accounts WHERE id=${job.requestedBy}::uuid) ON CONFLICT(event_key) DO NOTHING RETURNING id`;
      if(event.length) await tx.$executeRaw`INSERT INTO labassist_student.notification_inbox(event_id,recipient_id) SELECT ${event[0]!.id}::uuid,r.account_id FROM labassist_student.component_generation_job_requesters r JOIN labassist_student.accounts a ON a.id=r.account_id WHERE r.job_id=${job.id}::uuid ON CONFLICT DO NOTHING`;
    });
  }
}
