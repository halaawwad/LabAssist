import type { Candidate, Sql } from './types';
import { groundedCandidate } from './evidence';
import { digest } from './providers';
import inventory from './component-registry';
export type EvidenceReview = {
    candidateId: string;
    reviewer: string;
    sourceDocumentRevision: string;
    reviewedConditions: string[];
    decision: 'approve_for_release';
    reviewNotes: string;
};
/** Produces an append-only review manifest. Only the existing reviewed knowledge-release importer can activate rules. */
export async function reviewForPromotion(db: Sql, review: EvidenceReview) {
    if (review.decision !== 'approve_for_release' || !review.reviewer.trim() || review.reviewer.length > 160 || review.reviewNotes.trim().length < 20 || !review.reviewedConditions.length)
        throw Error('Explicit technical review required');
    const rows = await db.query<any>(`SELECT f.status,f.payload,c.id,c.page,c.section,c.text_content AS text,d.component,d.variant,d.revision,d.source_url AS url,d.id AS "documentId",d.title,d.publisher,d.evidence_quality AS "evidenceQuality",d.metadata,COALESCE((SELECT disposition FROM labassist_wiring_rag.document_reviews r WHERE r.document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1),'eligible') AS source_disposition FROM labassist_wiring_rag.candidates f JOIN labassist_wiring_rag.chunks c ON c.id=f.chunk_id JOIN labassist_wiring_rag.documents d ON d.id=c.document_id WHERE f.id=$1`, [review.candidateId]);
    const excluded=await db.query('SELECT id FROM labassist_wiring_rag.candidate_reviews WHERE candidate_id=$1 LIMIT 1',[review.candidateId]);
    if(excluded.rows.length)throw Error('Candidate has an unresolved rejection/revision review; preserve it and submit a new corrected candidate');
    const row = rows.rows[0];
    if (!row || row.source_disposition==='excluded' || Object.prototype.hasOwnProperty.call(row.metadata ?? {}, 'synthetic') || row.evidenceQuality === 'unreviewed' || row.status !== 'candidate' || row.revision !== review.sourceDocumentRevision)
        throw Error('Candidate is absent, contradictory or wrong revision');
    const pins = inventory.components.find(c => c.id === row.component)?.connectorNames || [];
    const fact = groundedCandidate(row.payload, [row], pins);
    if (!fact || JSON.stringify(fact.conditions) !== JSON.stringify(review.reviewedConditions))
        throw Error('Evidence or operating conditions do not match the review');
    const rivals = await db.query<{
        payload: Candidate;
    }>(`SELECT payload FROM labassist_wiring_rag.candidates WHERE component=$1 AND variant=$2 AND quantity=$3 AND rating_class=$4 AND unit=$5 AND id<>$6`, [fact.component, fact.variant, fact.quantity, fact.ratingClass, fact.unit, review.candidateId]);
    if (rivals.rows.some(r => JSON.stringify(r.payload.conditions) === JSON.stringify(fact.conditions) && JSON.stringify(r.payload.pins) === JSON.stringify(fact.pins) && JSON.stringify([r.payload.min, r.payload.max, r.payload.value]) !== JSON.stringify([fact.min, fact.max, fact.value])))
        throw Error('Contradictory evidence requires resolution before release');
    const id = digest(JSON.stringify([review, row.payload]));
    const version = 'wiring-reviewed-' + id.slice(0, 20);
    await db.query(`INSERT INTO labassist_wiring_rag.promotions(id,candidate_id,release_version,reviewer,evidence_review) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT DO NOTHING`, [id, review.candidateId, version, review.reviewer, JSON.stringify(review)]);
    return { version, status: 'reviewed_manifest_requires_release_validation', candidate: fact as Candidate, source: { documentId: row.documentId, revision: row.revision, url: row.url, page: row.page, section: row.section }, review, authoritativeRulesChanged: false, activation: 'Run the cumulative knowledge release validation/import workflow; never update V6 or auto-activate this manifest.' };
}
