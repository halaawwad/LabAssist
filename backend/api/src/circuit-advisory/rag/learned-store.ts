import {createHash} from 'node:crypto';
import type {Database} from '../../database/database.service';
import type {WiringKnowledge,ElectricalFact} from '../knowledge-types';
import type {ArchiveData} from '../../../../../shared/contracts/circuits';
import type {AnalysisConditions} from '../conditions';
import type {Model} from '../engine';
import type {WiringFinding} from '../../../../../shared/contracts/circuit-advisory';
import {buildCircuitGraph} from '../graph';
const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b,'en')).map(([k,x])=>[k,ordered(x)])):v;
export const learnedChecksum=(v:unknown)=>createHash('sha256').update(JSON.stringify(ordered(v))).digest('hex');
export async function withApprovedLearnedKnowledge(db:Database,k:WiringKnowledge):Promise<WiringKnowledge>{
 const rows=await db.$queryRawUnsafe<{version:string;checksum:string;payload:any}[]>("SELECT version,checksum,payload FROM labassist_student.wiring_knowledge_releases WHERE payload->>'classification' IN ('reviewed-rag-electrical-facts-v1','reviewed-electrical-fact-transitions-v1') ORDER BY created_at,version");
 let result:WiringKnowledge={...k,facts:[...k.facts],evidence:[...k.evidence]};
 for(const row of rows){const p=row.payload;if(row.version!==p.version||learnedChecksum(p)!==row.checksum||p.review?.decision!=='approve_for_release')throw Error('Unverified learned knowledge release');
  if(p.classification==='reviewed-electrical-fact-transitions-v1'){
   if(!p.review?.reviewer?.trim()||!Array.isArray(p.transitions)||p.transitions.length<1||p.transitions.length>32)throw Error('Reviewed fact transitions required');
   const inactive=[...((result['inactiveElectricalFacts']??[]) as any[])];
   for(const t of p.transitions){const old=result.facts.find(f=>f.id===t.factId);if(!old||learnedChecksum(old)!==t.expectedFactChecksum||typeof t.reason!=='string'||t.reason.trim().length<20||!['withdraw','replace'].includes(t.action))throw Error('Invalid or stale electrical fact transition');
    if(t.action==='replace'){const replacement=result.facts.find(f=>f.id===t.replacementFactId);if(!replacement||replacement.id===old.id||replacement.verificationStatus!=='evidence_reviewed_rag_release'||replacement.model!==old.model||replacement.modelVersion!==old.modelVersion||replacement['variant']!==old['variant']||replacement.quantity!==old.quantity||replacement.unit!==old.unit)throw Error('Replacement requires an independently approved matching fact');}
    result={...result,facts:result.facts.filter(f=>f.id!==old.id)};inactive.push({fact:old,transitionVersion:row.version,reason:t.reason,...(t.action==='replace'?{replacementFactId:t.replacementFactId}:{})});
   }
   result={...result,inactiveElectricalFacts:inactive};continue;
  }
  if(!Array.isArray(p.facts)||!Array.isArray(p.evidence))throw Error('Learned facts and source records required');
  for(const f of p.facts){if(((result['inactiveElectricalFacts']??[]) as any[]).some(x=>x.fact.id===f.id))throw Error('Withdrawn fact ID cannot be silently reactivated');if(f.verificationStatus!=='evidence_reviewed_rag_release'||!f.variant||!f.sourceReferences?.length||!f.evidenceIds.every((id:string)=>p.evidence.some((e:any)=>e.id===id)))throw Error('Invalid learned fact provenance');const old=result.facts.find(x=>x.id===f.id);if(old&&learnedChecksum(old)!==learnedChecksum(f))throw Error('Learned fact revision collision');if(!old)result.facts.push(f);}
  for(const e of p.evidence)if(!result.evidence.some(x=>x.id===e.id))result.evidence.push(e);
 }
 return result;
}
