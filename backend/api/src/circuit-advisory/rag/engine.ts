import {quantityMatchesEvidence,interfaceEvidenceApplicable} from './quantity-evidence';
import { validateSourceBody } from './source-quality';
import { BadRequestException } from '@nestjs/common';
import inventory from './component-registry';
import { digest } from './providers';
import { extract, chunks } from './extract';
import { approvedUrl } from './online';
import { TOPICS, type Sql, type Embeddings, type DocumentMeta, type Query, type Passage, type Retrieval } from './types';
export class ElectricalRag {
    constructor(private db: Sql, private embedding: Embeddings, private ttlSeconds = 86400) { }
    async ingest(meta: DocumentMeta, body: Buffer, signal?: AbortSignal) {
        approvedUrl(meta.sourceUrl);
        validateSourceBody(meta.sourceUrl,body,meta.mediaType);
        if (!inventory.components.some(c => c.id === meta.component) || !/^[-a-zA-Z0-9_.:]{1,100}$/.test(meta.variant) || !meta.revision.trim() || meta.revision.length > 160 || !meta.licenseEvidence.trim() || !['permitted_internal_index', 'open_license', 'evaluation_only'].includes(meta.licenseStatus) || meta.licenseStatus === 'evaluation_only' && process.env.NODE_ENV === 'production')
            throw Error('Unreviewed document identity or licensing');
        const size = await this.db.query<{
            n: number;
        }>(`SELECT count(*)::int n FROM labassist_wiring_rag.documents`);
        const sha = digest(body), proposedId = digest(JSON.stringify([meta.sourceUrl, meta.component, meta.variant, meta.revision, sha]));
        const storedDocument=(await this.db.query<{id:string}>('SELECT id FROM labassist_wiring_rag.documents WHERE source_url=$1 AND component=$2 AND variant=$3 AND revision=$4 AND sha256=$5',[meta.sourceUrl,meta.component,meta.variant,meta.revision,sha])).rows[0];
        const id=storedDocument?.id??proposedId;
        const exists = (await this.db.query('SELECT id FROM labassist_wiring_rag.documents WHERE id=$1', [id])).rows.length > 0;
        if (!exists && size.rows[0].n >= 300)
            throw Error('Document storage capacity reached; review retention policy');
        const sourcePages = await extract(body, meta);
        const extracted = chunks(sourcePages);
        await this.db.query(`INSERT INTO labassist_wiring_rag.documents(id,source_url,publisher,title,component,variant,revision,media_type,sha256,license_status,evidence_quality,metadata,body)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13) ON CONFLICT DO NOTHING`, [id, meta.sourceUrl, meta.publisher, meta.title, meta.component, meta.variant, meta.revision, meta.mediaType, sha, meta.licenseStatus, meta.evidenceQuality, JSON.stringify(meta), body]);
        const vector = await this.vectorReady();
        let embedded = 0, unavailable = 0;
        for (let i = 0; i < extracted.length; i++) {
            signal?.throwIfAborted();
            const p = extracted[i], chunkId = digest(id + ':' + (meta.readingOrder?meta.readingOrder+':':'') + i), hash = digest(p.text);
            await this.db.query(`INSERT INTO labassist_wiring_rag.chunks(id,document_id,ordinal,page,section,text_content,structure,content_sha256) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8) ON CONFLICT DO NOTHING`, [chunkId, id, (meta.readingOrder?1000000:0)+i, p.page, p.section, p.text, JSON.stringify(p.structure), hash]);
            const old = (await this.db.query<{
                embedding_data: number[];
            }>(`SELECT embedding_data FROM labassist_wiring_rag.embeddings WHERE content_sha256=$1 AND provider_model=$2 LIMIT 1`, [hash, this.embedding.identity])).rows[0];
            try {
                const v = old?.embedding_data || (await this.embedding.embed(['search_document: ' + p.text], signal))[0];
                if (vector)
                    await this.db.query(`INSERT INTO labassist_wiring_rag.embeddings(chunk_id,provider_model,dimensions,content_sha256,embedding_data,embedding) VALUES($1,$2,$3,$4,$5,$6::public.vector) ON CONFLICT DO NOTHING`, [chunkId, this.embedding.identity, v.length, hash, v, JSON.stringify(v)]);
                else
                    await this.db.query(`INSERT INTO labassist_wiring_rag.embeddings(chunk_id,provider_model,dimensions,content_sha256,embedding_data) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [chunkId, this.embedding.identity, v.length, hash, v]);
                embedded++;
            }
            catch (e) {
                if (signal?.aborted)
                    throw e;
                unavailable++;
            }
        }
        return { id, duplicate: exists, pages: sourcePages.length, chunks: extracted.length, embedded, unavailable, vectorReady: vector };
    }
    async vectorReady() { return !!(await this.db.query<{
        ready: boolean;
    }>(`SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='labassist_wiring_rag' AND table_name='embeddings' AND column_name='embedding') ready`)).rows[0]?.ready; }
    validate(q: Query) {
        if(q.quantities && (q.quantities.length>8||q.quantities.some(t=>!/^[-a-z_]{1,80}$/.test(t))))throw new BadRequestException("Invalid electrical quantities");
        const c = inventory.components.find(c => c.id === q.component);
        if (!c || !TOPICS.includes(q.topic) || !/^[-a-zA-Z0-9_.:]{1,100}$/.test(q.variant) || q.revision !== undefined && (!q.revision || q.revision.length > 160) || q.pin !== undefined && !c.connectorNames.includes(q.pin))
            throw new BadRequestException('Invalid component, variant, topic or canonical pin');
    }
    async retrieve(q: Query, signal?: AbortSignal): Promise<Retrieval> {
        this.validate(q);
        signal?.throwIfAborted();
        const corpus = (await this.db.query<{
            revision: string;
        }>(`SELECT COALESCE(md5(string_agg(id||':'||(SELECT COALESCE(md5(string_agg(c.id,',' ORDER BY c.id)),'empty') FROM labassist_wiring_rag.chunks c WHERE c.document_id=documents.id),',' ORDER BY id)),'empty') revision FROM labassist_wiring_rag.documents WHERE NOT (metadata ? 'synthetic') AND COALESCE((SELECT disposition FROM labassist_wiring_rag.document_reviews r WHERE r.document_id=documents.id ORDER BY created_at DESC,id DESC LIMIT 1),'eligible')<>'excluded' AND component=$1 AND variant=$2 AND ($3::text IS NULL OR revision=$3)`, [q.component, q.variant, q.revision || null])).rows[0].revision;
        const key = digest(JSON.stringify([q, corpus, this.embedding.identity, 'rrf-v7-interface-aware-quantity']));
        const cached = await this.db.query<{
            payload: Retrieval;
        }>('SELECT payload FROM labassist_wiring_rag.cache WHERE key=$1 AND expires_at>now()', [key]);
        if (cached.rows[0])
            return { ...cached.rows[0].payload, cache: 'hit' };
        const terms = [q.component, q.topic, ...(q.pin ? [q.pin] : []),...(q.quantities??[]).map(x=>x.replaceAll('_',' '))].join(' OR ');
        const fields = `c.id,d.id AS "documentId",d.component,d.variant,d.revision,d.title,d.source_url AS url,d.publisher,c.page,c.section,c.text_content AS text,d.evidence_quality AS "evidenceQuality"`;
        const exact = await this.db.query<Passage>(`SELECT ${fields} FROM labassist_wiring_rag.chunks c JOIN labassist_wiring_rag.documents d ON d.id=c.document_id WHERE NOT (d.metadata ? 'synthetic') AND COALESCE((SELECT disposition FROM labassist_wiring_rag.document_reviews r WHERE r.document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1),'eligible')<>'excluded' AND d.component=$1 AND d.variant=$2 AND ($3::text IS NULL OR d.revision=$3) AND (c.search_vector @@ websearch_to_tsquery('simple',$4) OR ($5::text IS NOT NULL AND position($5 in c.text_content)>0)) ORDER BY CASE WHEN $5::text IS NOT NULL AND position($5 in c.text_content)>0 THEN 1 ELSE 0 END DESC,ts_rank(c.search_vector,websearch_to_tsquery('simple',$4)) DESC,c.id LIMIT 16`, [q.component, q.variant, q.revision || null, terms, q.pin || null]);
        let semantic: Retrieval['semantic'] = 'unavailable';
        let vectorRows: Passage[] = [];
        if (corpus !== 'empty' && await this.vectorReady())
            try {
                const queryKey = digest('query:' + this.embedding.identity + JSON.stringify(q));
                const embCache = await this.db.query<{
                    payload: number[];
                }>('SELECT payload FROM labassist_wiring_rag.cache WHERE key=$1 AND expires_at>now()', [queryKey]);
                const v = embCache.rows[0]?.payload || (await this.embedding.embed(['search_query: ' + q.component + ' ' + q.topic + ' ' + (q.pin || '')+' '+(q.quantities??[]).map(x=>x.replaceAll('_',' ')).join(' ')], signal))[0];
                if (!embCache.rows.length)
                    await this.cache(queryKey, 'query_embedding', v, this.ttlSeconds);
                vectorRows = (await this.db.query<Passage>(`SELECT ${fields} FROM labassist_wiring_rag.embeddings e JOIN labassist_wiring_rag.chunks c ON c.id=e.chunk_id JOIN labassist_wiring_rag.documents d ON d.id=c.document_id WHERE NOT (d.metadata ? 'synthetic') AND COALESCE((SELECT disposition FROM labassist_wiring_rag.document_reviews r WHERE r.document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1),'eligible')<>'excluded' AND d.component=$1 AND d.variant=$2 AND ($3::text IS NULL OR d.revision=$3) AND e.provider_model=$4 AND e.dimensions=$5 AND e.embedding IS NOT NULL ORDER BY e.embedding <=> $6::public.vector,c.id LIMIT 16`, [q.component, q.variant, q.revision || null, this.embedding.identity, v.length, JSON.stringify(v)])).rows;
                semantic = 'completed';
            }
            catch (e) {
                if (signal?.aborted)
                    throw e;
            }
        const fused = new Map<string, Passage>();
        for (const [name, rows] of [['exact', exact.rows], ['semantic', vectorRows]] as const)
            rows.forEach((p, i) => { const old = fused.get(p.id) || { ...p, text: p.text.slice(0, 1800), score: 0, rankSources: [], limitations: ['Retrieved document evidence is unapproved; conditions and exact package must be checked.'] }; old.score += 1 / (40 + i); old.rankSources.push(name); fused.set(p.id, old); });
        const termsByTopic: Record<string, RegExp> = { test: /test|measur|application|example|connect|typical/i, supply: /supply|voltage|VCC|VDD|VIN|\bVS\b/i, ground: /ground|GND|VSS|return/i, gpio: /GPIO|digital|input|output/i, adc: /ADC|analog|analogue|output voltage/i, pwm: /PWM|pulse.width|duty|servo/i, i2c: /I2C|I²C|SDA|SCL|two.wire/i, spi: /SPI|MOSI|MISO|SCLK|chip.select/i, uart: /UART|USART|RXD|TXD|serial port/i, protection: /protect|diode|clamp|fuse|inductive|forward current|forward voltage|maximum ratings|regulator|jumper|JD.?VCC|opto/i, troubleshooting: /test|error|fault|problem|noise|application|connect/i };
        for(const p of fused.values())for(const term of q.quantities??[]){const text=p.text.toLowerCase().replace(/\s+/g,' ');if(quantityMatchesEvidence(term,text)){p.score+=.1;if(/absolute maximum ratings|recommended operating conditions|electrical characteristics|electrical \/ optical characteristics/i.test(p.text))p.score+=.2;}}
        if(q.quantities?.some(t=>t.startsWith('operating_')))for(const p of fused.values()){if(/recommended operating conditions|electrical characteristics/i.test(p.text))p.score+=.25;if(/absolute maximum|limiting values/i.test(p.text))p.score-=.3;}
        const relevant = [...fused.values()].filter(p => interfaceEvidenceApplicable(q.topic,q.quantities??[],p.text)).filter(p => termsByTopic[q.topic].test(p.text)||(q.quantities??[]).some(quantity=>quantityMatchesEvidence(quantity,p.text)));
        const result: Retrieval = { status: relevant.length ? 'evidence_found' : 'needs_information', passages: relevant.sort((a, b) => b.score - a.score).slice(0, 5), semantic, cache: 'miss', online: 'not_requested', authoritativeRulesChanged: false, limitations: ['Static evidence retrieval is not electrical simulation or physical testing.', ...(semantic === 'unavailable' ? ['Semantic retrieval unavailable; exact cached/local retrieval remains available.'] : [])] };
        await this.cache(key, 'retrieval', result, semantic === 'unavailable' ? 60 : this.ttlSeconds);
        return result;
    }
    async cache(key: string, kind: string, payload: unknown, ttl: number) {
        await this.db.query('DELETE FROM labassist_wiring_rag.cache WHERE expires_at<now()');
        const n = (await this.db.query<{
            n: number;
        }>('SELECT count(*)::int n FROM labassist_wiring_rag.cache')).rows[0].n;
        if (n >= 3000)
            return;
        await this.db.query(`INSERT INTO labassist_wiring_rag.cache(key,kind,payload,expires_at) VALUES($1,$2,$3::jsonb,now()+$4*interval '1 second') ON CONFLICT(key) DO UPDATE SET payload=EXCLUDED.payload,expires_at=EXCLUDED.expires_at`, [key, kind, JSON.stringify(payload), Math.min(Math.max(ttl, 1), 604800)]);
    }
}
