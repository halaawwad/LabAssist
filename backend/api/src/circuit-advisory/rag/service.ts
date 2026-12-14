import {quantityMatchesEvidence} from './quantity-evidence';
import {needsCircuitInterpretation,type EvidenceRelation} from './reasoning';
import {publicElectricalContext,type CircuitContextInput} from './technical-context';
import { Pool } from 'pg';
import { ElectricalRag } from './engine';
import { OllamaEmbeddings, OpenAIEmbeddings, ApiBudget, digest } from './providers';
import { AcquisitionBudget,RuntimeAcquisitionBudget } from './acquisition-budget';
import { OpenAIEvidence, storeCandidate,groundedCandidate } from './evidence';
import { trustedFetch, technicalSearch } from './online';
import { validateSourceBody } from './source-quality';
import documentLibrary from '../data/wiring-document-library.v19.json';
import {DEFAULT_KNOWLEDGE as k} from '../knowledge-data';
import inventory from './component-registry';
import type { Query, Sql, Retrieval, DocumentMeta } from './types';
let pool: Pool | undefined;
export function ragStore(): Sql | null {
    const url = process.env.RAG_DATABASE_URL;
    if (!url)
        return null;
    pool ??= new Pool({ connectionString: url, max: 3, connectionTimeoutMillis: 2000, idleTimeoutMillis: 10000, allowExitOnIdle: true });
    return { query: async <T>(text: string, values: unknown[] = []) => ({ rows: (await pool!.query(text, values)).rows as T[] }) };
}
export function sourceCandidates(component: string, variant?: string) {
    const spec = (k.componentSpecs??[]).find(s => s.model === component);
    const profiles=(k.verifiedVirtualProfiles??[]) as {id:string;model:string;evidenceIds:string[]}[];const profileEvidence=profiles.filter(p=>p.model===component&&(!variant||p.id===variant)).flatMap(p=>p.evidenceIds);
    const indexed = documentLibrary.documents.filter(d=>d.component===component&&(!('retrievalDisposition' in d)||d.retrievalDisposition!=='excluded_non_document')&&(!variant||d.variant===variant))
      .map(d=>({url:d.url,title:d.title,revision:d.revision,sourceScope:d.scope+' '+d.applicability,evidenceId:d.id,sourceVariant:d.variant as string|undefined}));
    const original = k.evidence.filter(e => (spec?.evidenceIds.includes(e.id)||profileEvidence.includes(e.id)) && /^https:/.test(e.url))
      .map(e=>({url:e.url,title:e.title,revision:e.documentRevision||'unversioned',sourceScope:e.scope,evidenceId:e.id,sourceVariant:'documentVariant' in e&&typeof e.documentVariant==='string'?e.documentVariant:undefined}));
    const seen=new Set<string>();return [...indexed,...original].filter(source=>{if(seen.has(source.url))return false;seen.add(source.url);return true;});
}

type LocalKnowledge = {
    component: (typeof inventory.components)[number];
    procedures: typeof inventory.procedures;
    compatibility: typeof inventory.compatibilityMatrix;
    facts: typeof k.facts;
    sourceCandidates: ReturnType<typeof sourceCandidates>;
};
type AssistanceResult = {local:LocalKnowledge; retrieval:Retrieval; candidates:unknown[]; openAI:string; discoveries?:unknown[]; authoritativeRulesChanged?:boolean; usage?:unknown; callId?:string; rejected?:number};
// This is an acquisition trigger, never proof that a numeric specification is valid.
export function needsAdditionalEvidence(q: Query, retrieval: Retrieval): boolean {
 if(!retrieval.passages.length)return true;
 const text=retrieval.passages.map(p=>p.text??'').join(' ');
 return(q.quantities??[]).some(quantity=>!quantityMatchesEvidence(quantity,text));
}
const inflight = new Map<string, Promise<AssistanceResult>>();
export async function assistance(q: Query, options: {
    allowOnline: boolean;
    allowOpenAI: boolean;
    language: 'ar' | 'en' | 'mixed';
    actor: string;
    circuitContext?:CircuitContextInput;
    /** Internal authorized acquisition job only; never forwarded from HTTP DTOs. */
    technicalAcquisitionScope?:string;
}, signal?: AbortSignal) {
    if(options.technicalAcquisitionScope&&(process.env.NODE_ENV==='production'||options.technicalAcquisitionScope!==process.env.RAG_ACQUISITION_SCOPE))throw Error('Invalid technical acquisition scope');
    const db = ragStore();
    const c = inventory.components.find(c => c.id === q.component);
    if (!c)
        throw Error('Unknown component');
    const procedures = inventory.procedures.filter(p => p.applicableModels.includes(q.component));
    const compatibility = inventory.compatibilityMatrix.filter(r => r.component === q.component);
    const local = { component: c, procedures, compatibility, facts: k.facts.filter(f => f.model === q.component), sourceCandidates: sourceCandidates(q.component) };
    const fallback = { local, retrieval: { status: 'needs_information', passages: [], semantic: 'unavailable', cache: 'miss', online: 'not_requested', authoritativeRulesChanged: false, limitations: ['RAG index unavailable; approved local validation continues.'] } as Retrieval, candidates: [], openAI: 'not_requested' };
    if (!db)
        return fallback;
    const provider = process.env.RAG_EMBED_PROVIDER === 'openai' && process.env.RAG_ALLOW_EXTERNAL_EMBEDDINGS === 'true' && process.env.OPENAI_API_KEY ? new OpenAIEmbeddings(process.env.OPENAI_API_KEY, new ApiBudget(db, process.env.RAG_BUDGET_SCOPE || 'labassist-electrical-rag', 10, 30000, digest(options.actor))) : new OllamaEmbeddings(process.env.RAG_OLLAMA_URL, process.env.RAG_EMBED_MODEL, process.env.RAG_EMBED_REVISION);
    const rag = new ElectricalRag(db, provider);
    rag.validate(q);
    const scope = digest(JSON.stringify([q, options.language, options.allowOnline, options.allowOpenAI, options.actor,options.technicalAcquisitionScope??null, options.circuitContext?publicElectricalContext(options.circuitContext.data,options.circuitContext.models,options.circuitContext.focus,options.circuitContext.findings):null]));
    const work = inflight.get(scope) ?? (async () => {
        let retrieval = await rag.retrieve(q, signal);
        const discoveries: unknown[] = [];
        const onlineKey = digest(JSON.stringify(['online-v2', q.component, q.variant, q.revision??null, q.topic, q.quantities??[]]));
        const priorOnline = options.allowOnline ? await db.query<{
            payload: unknown[];
        }>('SELECT payload FROM labassist_wiring_rag.cache WHERE key=$1 AND expires_at>now()', [onlineKey]) : { rows: [] };
        if (priorOnline.rows[0]) {
            discoveries.push(...priorOnline.rows[0].payload);
            retrieval = { ...retrieval, online: discoveries.length ? 'completed' : 'unavailable' };
        }
        if (needsAdditionalEvidence(q, retrieval) && options.allowOnline && !priorOnline.rows.length) {
            // Online discovery does not silently assign a module identity or copy a license.
            for (const source of sourceCandidates(q.component,q.variant).slice(0, 1))
                try {
                    const fetched = await trustedFetch(source.url, signal);
                    validateSourceBody(source.url,fetched.body,fetched.body.subarray(0,5).toString()==='%PDF-'?'application/pdf':'text/html');
                    const exactVariant = ((k.electricalVariants??[]) as {id:string;model:string;verificationStatus:string}[]).find(v => v.id === q.variant && v.model === q.component && v.verificationStatus === 'documented_selected_variant');
                    if (exactVariant && source.sourceVariant===q.variant && process.env.RAG_ALLOW_EVALUATION_SOURCES === 'true' && process.env.NODE_ENV !== 'production') {
                        const knownHash = (await db.query('SELECT id FROM labassist_wiring_rag.documents WHERE source_url=$1 AND component=$2 AND variant=$3 AND revision=$4 AND sha256=$5', [source.url, q.component, q.variant, source.revision, digest(fetched.body)])).rows.length > 0;
                        await rag.ingest({ sourceUrl: source.url, publisher: new URL(source.url).hostname, title: source.title, component: q.component, variant: q.variant, revision: knownHash ? source.revision : 'unverified-' + digest(fetched.body).slice(0, 16), mediaType: fetched.body.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : 'text/html', licenseStatus: 'evaluation_only', licenseEvidence: 'Private development evaluation only; redistribution rights unresolved', evidenceQuality: knownHash ? 'manufacturer' : 'unreviewed', sourceScope: source.sourceScope + (knownHash ? '' : ' New source checksum; document revision must be reviewed.') }, fetched.body, signal);
                        retrieval = await rag.retrieve(q, signal);
                    }
                    discoveries.push({ ...source, retrievedBytes: fetched.body.length, sha256: digest(fetched.body), status: 'fetched_needs_identity_and_licensing_review' });
                }
                catch {
                    retrieval.limitations.push('Approved source is inaccessible or blocked by robots/access policy.');
                }
            if (!discoveries.length && process.env.TAVILY_API_KEY)
                try {
                    discoveries.push(...await technicalSearch(q.component, q.topic, process.env.TAVILY_API_KEY, signal));
                }
                catch {
                    retrieval.limitations.push('Technical source search unavailable.');
                }
            retrieval = { ...retrieval, online: discoveries.length ? 'completed' : 'unavailable' };
            await rag.cache(onlineKey, 'online_discovery', discoveries, discoveries.length ? 86400 : 300);
        }
        const candidates: unknown[] = [];const relations:EvidenceRelation[]=[];
        let openAI = 'not_requested';let usage:unknown,callId:string|undefined,rejected:number|undefined,providerFailure:string|undefined;
        if (options.allowOpenAI && retrieval.passages.length && process.env.OPENAI_API_KEY) {
            const relationContext=options.circuitContext&&needsCircuitInterpretation(q.quantities??[])?publicElectricalContext(options.circuitContext.data,options.circuitContext.models,options.circuitContext.focus,options.circuitContext.findings):undefined;
            const cacheKey = digest(JSON.stringify([relationContext?'openai-extract-v8-contextual-relations':'openai-extract-v10-characteristic-timing-columns', q, retrieval.passages.map(p => p.id), process.env.RAG_OPENAI_MODEL || 'gpt-4.1-mini',...(relationContext?[relationContext]:[])]));
            const cached = await db.query<{
                payload: unknown;
            }>('SELECT payload FROM labassist_wiring_rag.cache WHERE key=$1 AND expires_at>now()', [cacheKey]);
            const reusable=!relationContext&&q.quantities?.length?(await db.query<{id:string;status:string;fact:unknown}>("SELECT f.id,f.status,f.payload AS fact FROM labassist_wiring_rag.candidates f WHERE f.component=$1 AND f.variant=$2 AND f.quantity=ANY($3::text[]) AND f.chunk_id=ANY($4::text[]) AND f.status='candidate' AND NOT EXISTS(SELECT1 FROM labassist_wiring_rag.candidate_reviews r WHERE r.candidate_id=f.id) ORDER BY f.created_at DESC LIMIT4".replace('SELECT1','SELECT 1').replace('LIMIT4','LIMIT 4'),[q.component,q.variant,q.quantities,retrieval.passages.map(p=>p.id)])).rows.filter(row=>!!groundedCandidate(row.fact,retrieval.passages,c.connectorNames)):[];
            if(reusable.length&&q.quantities?.every(quantity=>reusable.some(row=>(row.fact as any).quantity===quantity))){candidates.push(...reusable);openAI='source_revalidated_candidate_reuse';}
            else if (cached.rows[0]) {
                const saved = cached.rows[0].payload;
                if (Array.isArray(saved)) candidates.push(...saved);
                else if(saved&&typeof saved==='object'&&'candidates' in saved){const v=saved as {candidates:unknown[];relations:EvidenceRelation[]};if(Array.isArray(v.candidates))candidates.push(...v.candidates);if(relationContext&&Array.isArray(v.relations))relations.push(...v.relations);}
                openAI = saved&&typeof saved==='object'&&'unavailable' in saved?'unavailable_or_budget_limited_cached':'cached';
            }
            else
                try {
                    const model = process.env.RAG_OPENAI_MODEL || 'gpt-4.1-mini';
                    if (!['gpt-4.1-mini', 'gpt-4.1-nano', 'gpt-4o-mini'].includes(model))
                        throw Error('Configure reviewed model pricing bounds before enabling this model');
                    const answer = await new OpenAIEvidence(process.env.OPENAI_API_KEY, (options.technicalAcquisitionScope?new AcquisitionBudget(db,options.technicalAcquisitionScope):process.env.RAG_ACQUISITION_SCOPE ? new RuntimeAcquisitionBudget(db, process.env.RAG_ACQUISITION_SCOPE,digest(options.actor)) : new ApiBudget(db, process.env.RAG_BUDGET_SCOPE || 'labassist-electrical-rag', 10, 30000, digest(options.actor))), model).extract(retrieval.passages, c.connectorNames, options.language, signal,q.quantities??[],options.circuitContext);
                    usage=answer.usage;callId=answer.callId;rejected=answer.rejected;relations.push(...answer.relations);
                    for (const candidate of answer.candidates)
                        candidates.push({ ...await storeCandidate(db, candidate), fact: candidate });
                    await rag.cache(cacheKey, 'openai_candidates', relationContext?{candidates,relations}:candidates, candidates.length||relations.length?604800:300);
                    openAI = 'completed';
                }
                catch(error) {
                    if(signal?.aborted)throw error;
                    openAI = 'unavailable_or_budget_limited';
                    const message=error instanceof Error?error.message:'Unknown provider failure';providerFailure=/^(API |Acquisition |OpenAI |Invalid |Noncanonical |Unsupported |Technical |Rejected |budget|grant|daily|monthly)/i.test(message)?message.slice(0,200):'provider_processing_failed';
                    await rag.cache(cacheKey,'openai_failure',{unavailable:true},60);
                }
        }
        return { local, retrieval, discoveries, candidates, relations,openAI, usage,callId,rejected,providerFailure,budgetPurpose:options.technicalAcquisitionScope?'authorized_technical_acquisition':'ordinary_student_runtime',authoritativeRulesChanged: false };
    })();
    inflight.set(scope, work);
    try {
        return await work;
    }
    catch (error) {
        if (signal?.aborted) throw error;
        // An index/cache outage must not remove approved local guidance.
        return { ...fallback, retrieval: { ...fallback.retrieval,
            limitations: ['RAG retrieval unavailable; approved local guidance and deterministic validation continue.'] } };
    }
    finally {
        inflight.delete(scope);
    }
}
