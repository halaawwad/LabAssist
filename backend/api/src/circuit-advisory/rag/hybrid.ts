import {isOperatingGuidance} from '../finding-status';
import {missingOperatingInputs} from './missing-inputs';
import {hybridFeedback} from './feedback';
import {electricalAcquisitionTargets} from './acquisition-planner';
import inventory from '../data/wiring-knowledge.v6.json';
import {assistance,ragStore} from './service';
import {sourceCandidates} from './service';
import type {ArchiveData} from '../../../../../shared/contracts/circuits';
import type {WiringReview,WiringLanguage} from '../../../../../shared/contracts/circuit-advisory';
import type {AnalysisConditions} from '../conditions';
import componentInventory from './component-registry';
import type {Topic} from './types';
export type HybridMode='local'|'rag'|'openai'|'auto';
export function automaticHybridMode():Exclude<HybridMode,'auto'>{if(!process.env.RAG_DATABASE_URL)return 'local';return process.env.OPENAI_API_KEY&&process.env.RAG_ACQUISITION_SCOPE&&process.env.RAG_OFFLINE!=='1'?'openai':'rag';}
export function selectEvidenceIdentity(component:string,selectedVariant:string|null,sources:Array<{component:string;variant:string;revision:string}>){
 const exact=sources.find(s=>s.component===component&&s.variant===selectedVariant);
 // An explicitly selected board/module must never inherit a different chip/revision.
 const reference=selectedVariant?exact:sources.find(s=>s.component===component);
 return {variant:selectedVariant??reference?.variant??'generic-unverified',revision:reference?.revision,referenceOnly:!selectedVariant};
}

export async function enrichElectricalReview(data:ArchiveData,c:AnalysisConditions,review:WiringReview,mode:HybridMode,actor:string,language:WiringLanguage,signal?:AbortSignal,approvedFacts: Array<{model:string;variant?:string;quantity:string;verificationStatus?:string}>=[],technicalAcquisitionScope?:string){
 const candidates=review.findings.filter(f=>['MODEL','KNOWLEDGE_GAP','POWER_BUDGET','LOAD','LIMITATION','MODULE_LOAD_GAP','MODULE_HEATER','FIRMWARE_CONDITION','UART_CONDITION','DRIVER_CONDITION','DRIVER_CURRENT_SETTING'].includes(f.code)||['POLARITY','DC_LED_POLARITY'].includes(f.code)&&f.partIds.some(id=>data.parts.some(p=>p.id===id&&['led-green','led-red'].includes(p.type))));
 const unresolved=new Set([...data.parts.filter(p=>review.coverage.unverifiedModels.includes(p.type)).map(p=>p.id),...candidates.flatMap(f=>f.partIds)]);
 const knowledgeGaps=data.parts.filter(p=>unresolved.has(p.id)).map(p=>{const relevant=candidates.filter(f=>f.partIds.includes(p.id));const operatingOnly=!review.coverage.unverifiedModels.includes(p.type)&&relevant.length>0&&relevant.every(f=>isOperatingGuidance(f.code));const target=electricalAcquisitionTargets(p,data,review.findings),local=missingOperatingInputs(p,review.findings,c);const quantities=operatingOnly?[]:target.quantities;return{partId:p.id,component:p.type,selectedVariant:c.componentVariants?.[p.id]??null,kind:quantities.length?(c.componentVariants?.[p.id]?'electrical_documentation':'identity_or_electrical_documentation'):'local_operating_inputs',needed:quantities,retrievableQuantities:quantities,cannotRetrieve:local,approvedParameterContract:inventory.componentParameterProfiles.find(profile=>profile.model===p.type)?.requiredParameters??[]};}).filter(g=>g.needed.length||g.cannotRetrieve.length);

 const requestedMode=mode;if(mode==='auto')mode=automaticHybridMode();
 if(mode==='local')return{review,mode:requestedMode,executionMode:mode,retrievals:[],knowledgeGaps,apiCalls:0,authoritativeRulesChanged:false};
 const db=ragStore();let sources:Array<{component:string;variant:string;revision:string}>=[];try{sources=db?(await db.query<{component:string;variant:string;revision:string}>(`SELECT DISTINCT component,variant,revision FROM labassist_wiring_rag.documents WHERE NOT (metadata ? 'synthetic') AND COALESCE((SELECT disposition FROM labassist_wiring_rag.document_reviews r WHERE r.document_id=documents.id ORDER BY created_at DESC,id DESC LIMIT 1),'eligible')<>'excluded' ORDER BY component,variant,revision`)).rows:[];}catch(error){if(signal?.aborted)throw error;return{review,mode:requestedMode,executionMode:'local' as const,retrievals:[],knowledgeGaps,apiCalls:0,authoritativeRulesChanged:false,limitations:['Evidence index unavailable; local findings retained without external inference.']};}

 const unique=new Map<string,typeof knowledgeGaps[number]>();for(const gap of knowledgeGaps)unique.set(gap.component+':'+(gap.selectedVariant??''),gap);
 const retrievals=[];let onlineAttempts=0,timedOut=false;const callerSignal=signal,deadline=AbortSignal.timeout(95000);signal=AbortSignal.any([deadline,...(callerSignal?[callerSignal]:[])]);
 for(const gap of [...unique.values()].slice(0,12)){
  callerSignal?.throwIfAborted();if(deadline.aborted){timedOut=true;break;}if(!gap.retrievableQuantities.length)continue;const part=data.parts.find(p=>p.id===gap.partId)!;const target=electricalAcquisitionTargets(part,data,review.findings);if(!target.quantities.length)continue;
  const identity=selectEvidenceIdentity(gap.component,gap.selectedVariant,sources);
  const variant=identity.variant;
  const topic:Topic=target.topic;
  const desiredQuantities=target.quantities;
  const quantities=desiredQuantities.filter(quantity=>!approvedFacts.some(f=>f.model===gap.component&&f.variant===variant&&(f.quantity===quantity||quantity==='forward_voltage'&&['forward_voltage_typical','forward_voltage_maximum'].includes(f.quantity))&&(f.verificationStatus==='evidence_reviewed_rag_release'||f.verificationStatus==='source_reviewed_virtual_model'&&['operating_supply_voltage','supply_voltage','forward_voltage','continuous_forward_current','reverse_voltage'].includes(quantity))));
  if(!quantities.length){retrievals.push({gap,query:{component:gap.component,variant,topic,quantities},referenceOnly:identity.referenceOnly,openAI:'not_needed_approved_local_knowledge',retrieval:{status:'approved_local_reuse',passages:[]}} as any);continue;}
  const connectedPins=componentInventory.components.find(c=>c.id===part.type)?.parameterContract.pins.filter(p=>data.wires.some(w=>[w.from,w.to].some(e=>e.partId===part.id&&e.pin===p.canonicalIndex)))??[];
  const hasPower=connectedPins.some(p=>p.catalogKind==='power'),hasGround=connectedPins.some(p=>p.catalogKind==='ground');
  const completeForPaidAnalysis=hasPower&&hasGround||!componentInventory.components.find(c=>c.id===part.type)?.parameterContract.pins.some(p=>p.catalogKind==='power');
  const canOnline=(mode==='openai'||requestedMode==='auto'&&mode==='rag')&&process.env.RAG_OFFLINE!=='1'&&onlineAttempts<2&&sourceCandidates(gap.component).length>0;if(canOnline)onlineAttempts++;
  let result;try{result=await assistance({component:gap.component,variant,topic,quantities,...(identity.revision?{revision:identity.revision}:{})},{actor,language,...(technicalAcquisitionScope?{technicalAcquisitionScope}:{}),allowOnline:canOnline,allowOpenAI:mode==='openai'&&completeForPaidAnalysis,circuitContext:{data,focus:[gap.partId],findings:review.findings,models:componentInventory.components.map(c=>({id:c.id,version:c.modelVersion,definition:{pins:[]},pins:c.parameterContract.pins.map(p=>({index:p.canonicalIndex,name:p.canonicalName,kind:p.catalogKind,direction:p.catalogDirection}))}))}},signal);}catch(error){if(callerSignal?.aborted)throw error;if(deadline.aborted){timedOut=true;retrievals.push({gap,query:{component:gap.component,variant,topic,quantities},referenceOnly:identity.referenceOnly,openAI:'unavailable_deadline',retrieval:{status:'needs_information',passages:[]}});break;}throw error;}
  retrievals.push({gap,query:{component:gap.component,variant,topic,quantities},referenceOnly:identity.referenceOnly,applicability:variant===gap.selectedVariant?'selected_variant_still_requires_conditions':'reference_document_does_not_identify_the_physical_component',...result});
 }
 return{review:hybridFeedback(data,review,retrievals,language),mode:requestedMode,executionMode:mode,knowledgeGaps,retrievals,apiCalls:retrievals.filter(r=>r.openAI==='completed').length,authoritativeRulesChanged:false,limitations:[...(timedOut?['External analysis deadline reached; local results retained.']:[]),'Unreviewed candidates never change electrical decisions.','Unknown firmware and physical identity remain unresolved even when related datasheets are available.']};
}
