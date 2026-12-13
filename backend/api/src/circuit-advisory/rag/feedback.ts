import {relationExplanation,type EvidenceRelation} from './reasoning';
import type {ArchiveData} from '../../../../../shared/contracts/circuits';
import type {WiringReview,WiringLanguage} from '../../../../../shared/contracts/circuit-advisory';
import type {Passage,Candidate} from './types';
import inventory from './component-registry';
import {digest} from './providers';
export function hybridFeedback(data:ArchiveData,review:WiringReview,retrievals:any[],language:WiringLanguage):WiringReview{
 const result={...review,findings:[...review.findings],evidence:[...review.evidence]};const ar=language!=='en';
 for(const r of retrievals.slice(0,3)){const id=r.gap?.partId,part=data.parts.find(p=>p.id===id);if(!part||r.openAI==='not_needed_approved_local_knowledge')continue;const passages:Passage[]=r.retrieval?.passages??[];
 const relations:EvidenceRelation[]=(r.relations??[]).filter((x:EvidenceRelation)=>x.component===part.type&&x.variant===r.query.variant&&passages.some(p=>p.id===x.chunkId));
 const candidates:Candidate[]=(r.candidates??[]).map((x:any)=>x.fact).filter((f:any)=>f&&f.component===part.type&&f.variant===r.query.variant&&passages.some(p=>p.id===f.chunkId));
 const applicable=!r.referenceOnly;const names=applicable?[...candidates,...relations].flatMap(f=>f.pins).filter(n=>inventory.components.find(c=>c.id===part.type)?.connectorNames.includes(n)):[];const pins=[...new Set(names)];
 const indices=inventory.components.find(c=>c.id===part.type)?.parameterContract.pins.filter(p=>pins.includes(p.canonicalName)).map(p=>p.canonicalIndex)??[];
 const wires=data.wires.filter(w=>[w.from,w.to].some(e=>e.partId===id&&indices.includes(e.pin))).map(w=>w.id);
 const evidenceIds=passages.slice(0,2).map(p=>'retrieved:'+p.id);for(const p of passages.slice(0,2))if(!result.evidence.some(e=>e.id==='retrieved:'+p.id))result.evidence.push({id:'retrieved:'+p.id,title:p.title,url:p.url,section:(p.page?'Page'+p.page+'; ':'')+p.section,scope:part.type,text:'Retrieved evidence; not approved electrical knowledge.'});
 const pending=[...new Set(candidates.map(f=>f.quantity))].join(', '); // Numeric candidates remain in the technical review store, not ordinary student advice.
 const needed=(r.query.quantities??[]).join(', ');const title=ar?'استكمال الأدلة الكهربائية':'Electrical evidence follow-up';
 let reason=!applicable?(ar?'استُرجع مرجع مرتبط، لكنه لا يثبت نسخة هذه القطعة؛ لم تُنسخ مواصفاته إليها.':'Related reference retrieved, but it does not identify this selected variant; specifications were not substituted.'):candidates.length?(ar?'استُخرجت معلومات مرشحة من المصدر وتنتظر المراجعة الفنية؛ لم تصبح حدودًا معتمدة بعد. ':'Source-grounded candidate information awaits technical review; it has not become an approved limit. ')+pending:passages.length?(ar?'المصدر المتاح لا يحسم جميع الكميات المطلوبة؛ تبقى النتيجة غير مكتملة. ':'Available evidence does not resolve all required quantities; analysis remains incomplete. ')+needed:(ar?'لم تتوفر أدلة مطابقة تكفي لاستكمال هذا الفحص. ':'No sufficient matching evidence is available for this check. ')+needed;
 if(String(r.openAI).includes('unavailable'))reason+=(ar?' التحليل الخارجي غير متاح أو وصل حد الوقت/الميزانية؛ الفحص المحلي مستمر.':' External analysis unavailable or time/budget limited; local checks continue.');
 if(applicable&&relations.length)reason+=' '+relations.map(x=>(ar?'علاقة استرشادية من المصدر: ':'Conditional source relationship: ')+relationExplanation(x.kind,ar)).join(' ');
 result.findings.push({id:digest([review.graphHash,id,reason].join('|')).slice(0,20),code:'HYBRID_EVIDENCE',severity:'information',partIds:[id],wireIds:wires,pins:pins.map(n=>id+':'+n),evidenceIds,corrections:[],title,reason,effect:ar?'الفحص المحلي يبقى المرجع؛ المعلومات المجهولة ليست دليل صحة.':'Local validation remains authoritative; unknown information is not proof of compatibility.',action:ar?'راجع المصدر والشروط. المراجعة الهندسية للمعرفة ليست مهمة الطالب، ولن تطبق تغييرات تلقائيًا.':'Inspect evidence and conditions. Knowledge approval is a technical-review task; circuit changes are never automatic.'});
 }
 if(result.findings.some(f=>f.code==='HYBRID_EVIDENCE')&&result.status==='no_detected_issue')result.status='needs_information';return result;
}
