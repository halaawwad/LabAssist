import {budgetedModelRates} from './model-budget';
import { randomUUID, createHash } from 'node:crypto';
import type { Embeddings, Sql } from './types';
export const digest = (x: string | Buffer) => createHash('sha256').update(x).digest('hex');
export function vectors(raw: unknown, count: number): number[][] {
    if (!Array.isArray(raw) || raw.length !== count)
        throw Error('Invalid embedding response');
    let dims = 0;
    for (const v of raw) {
        if (!Array.isArray(v) || !v.length || v.length > 4096 || !v.some(x => x !== 0) || v.some(x => typeof x !== 'number' || !Number.isFinite(x)))
            throw Error('Invalid embedding vector');
        if (dims && dims !== v.length)
            throw Error('Embedding dimensions changed');
        dims = v.length;
    }
    return raw as number[][];
}
export class OllamaEmbeddings implements Embeddings {
    readonly identity: string;
    constructor(private readonly base = 'http://127.0.0.1:11434', private readonly model = 'nomic-embed-text', revision = '0a109f422b47') {
        if (model !== 'nomic-embed-text' && revision === '0a109f422b47')
            throw Error('Set an explicit embedding model revision');
        const u = new URL(base);
        if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
            throw Error('Invalid configured embedding endpoint');
        this.identity = 'ollama:' + model + ':' + revision;
    }
    async embed(texts: string[], signal?: AbortSignal) {
        if (!texts.length || texts.length > 24 || texts.some(t => !t || t.length > 9000))
            throw Error('Embedding input bound');
        const r = await fetch(this.base + '/api/embed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: this.model, input: texts, truncate: false }), signal: AbortSignal.any([AbortSignal.timeout(45000), ...(signal ? [signal] : [])]) });
        if (!r.ok)
            throw Error('Local embeddings unavailable');
        const raw = await r.text();
        if (raw.length > 3e6)
            throw Error('Embedding response bound');
        return vectors(JSON.parse(raw).embeddings, texts.length);
    }
}
/** Atomic shared reservations. Failed/aborted calls consume reservations: no retry-spend loop. */
export class ApiBudget {
    constructor(private db: Sql, private scope = 'labassist-electrical-rag', private requests = 10, private tokens = 30000, private actor = 'local-evaluation') { }
    async beginCall(model:string){
        const id=randomUUID();
        await this.db.query('INSERT INTO labassist_wiring_rag.api_call_events(id,call_id,scope,actor_hash,event,model) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),id,this.scope,this.actor,'attempt',model]);
        return id;
    }
    async finishCall(id:string,model:string,status:number,requestId:string|null,usage:any,errorCode?:string){
        const prompt=Number.isInteger(usage?.prompt_tokens)?usage.prompt_tokens:null,completion=Number.isInteger(usage?.completion_tokens)?usage.completion_tokens:null,cached=Number.isInteger(usage?.prompt_tokens_details?.cached_tokens)?usage.prompt_tokens_details.cached_tokens:0;
        const rate=budgetedModelRates(model);
        const cost=prompt!==null&&completion!==null&&rate?((prompt-cached)*rate[0]+cached*rate[2]+completion*rate[1])/1e6:null;
        await this.db.query('INSERT INTO labassist_wiring_rag.api_call_events(id,call_id,scope,actor_hash,event,model,request_id,status,prompt_tokens,completion_tokens,cached_tokens,cost_usd,error_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[randomUUID(),id,this.scope,this.actor,'response',model,requestId,status,prompt,completion,cached,cost,errorCode?.slice(0,80)??null]);
    }
    async recordExtraction(callId:string,model:string,output:unknown,accepted:number,rejected:number){
        await this.db.query('INSERT INTO labassist_wiring_rag.extraction_observations(call_id,model,output,accepted_count,rejected_count) VALUES($1,$2,$3::jsonb,$4,$5) ON CONFLICT DO NOTHING',[callId,model,JSON.stringify(output),accepted,rejected]);
    }
    async reserve(tokens: number) {
        if (!Number.isInteger(tokens) || tokens < 1 || tokens > this.tokens)
            throw Error('API budget exceeded');
        // Conservative $5/$20 per-million upper accounting for configured supported models, not billing totals.
        const micro = tokens * 5 + 700 * 20;
        const bounded = (name: string, fallback: number, max: number) => { const n = Number(process.env[name] || fallback); if (!Number.isFinite(n) || n < 1 || n > max)
            throw Error('Invalid API budget configuration'); return Math.floor(n); };
        await this.db.query('SELECT labassist_wiring_rag.reserve_api($1,$2,$3,$4,$5,$6,$7,$8)', [this.scope, this.actor, tokens, micro, bounded('RAG_DAILY_REQUESTS', this.requests, 100), bounded('RAG_DAILY_TOKEN_LIMIT', this.tokens, 1000000), bounded('RAG_DAILY_MICRO_USD', 100000, 10000000), bounded('RAG_MONTHLY_MICRO_USD', 1000000, 100000000)]);
    }
}
export class OpenAIEmbeddings implements Embeddings {
    readonly identity = 'openai:text-embedding-3-small:1536';
    constructor(private key: string, private budget: ApiBudget) { }
    async embed(texts: string[], signal?: AbortSignal) {
        if(process.env.RAG_OFFLINE==='1')throw Error('Offline egress disabled');
        const inputBytes = Buffer.byteLength(texts.join(''), 'utf8');
        if (!texts.length || texts.length > 8 || inputBytes > 12000)
            throw Error('External embedding input bound');
        await this.budget.reserve(inputBytes + 64);
        const r = await fetch('https://api.openai.com/v1/embeddings', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + this.key }, body: JSON.stringify({ model: 'text-embedding-3-small', input: texts, dimensions: 1536 }), signal: AbortSignal.any([AbortSignal.timeout(25000), ...(signal ? [signal] : [])]) });
        if (!r.ok)
            throw Error('External embeddings unavailable');
        const text = await r.text();
        if (text.length > 2e6)
            throw Error('Embedding response bound');
        const data = JSON.parse(text).data;
        if (!Array.isArray(data))
            throw Error('Invalid response');
        return vectors(data.sort((a, b) => a.index - b.index).map(x => x.embedding), texts.length);
    }
}
