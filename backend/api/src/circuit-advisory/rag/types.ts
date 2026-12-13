export interface Sql {
    query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{
        rows: T[];
    }>;
}
export interface Embeddings {
    readonly identity: string;
    embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
}
export type DocumentMeta = {
    readingOrder?: 'geometry-rows-v1';
    sourceUrl: string;
    publisher: string;
    title: string;
    component: string;
    variant: string;
    revision: string;
    mediaType: 'application/pdf' | 'text/html' | 'text/markdown' | 'application/json';
    licenseStatus: 'permitted_internal_index' | 'open_license' | 'evaluation_only';
    licenseEvidence: string;
    evidenceQuality: 'manufacturer' | 'official_board' | 'credible_tutorial' | 'unreviewed';
    sourceScope: string;
};
export type Page = {
    page: number | null;
    section: string;
    text: string;
    structure: Record<string, unknown>;
};
export const TOPICS = ['test', 'supply', 'ground', 'gpio', 'adc', 'pwm', 'i2c', 'spi', 'uart', 'protection', 'troubleshooting'] as const;
export type Topic = typeof TOPICS[number];
export type Query = {
    component: string;
    variant: string;
    revision?: string;
    pin?: string;
    topic: Topic;
    quantities?: string[];
};
export type Passage = {
    id: string;
    documentId: string;
    component: string;
    variant: string;
    revision: string;
    title: string;
    url: string;
    publisher: string;
    page: number | null;
    section: string;
    text: string;
    score: number;
    rankSources: string[];
    evidenceQuality: string;
    limitations: string[];
};
export type Retrieval = {
    status: 'evidence_found' | 'needs_information';
    passages: Passage[];
    semantic: 'completed' | 'unavailable';
    cache: 'hit' | 'miss';
    online: 'not_requested' | 'completed' | 'unavailable';
    limitations: string[];
    authoritativeRulesChanged: false;
};
export type Candidate = {
    component: string;
    variant: string;
    quantity: string;
    unit: string;
    ratingClass: 'recommended' | 'absolute_maximum' | 'typical' | 'nominal' | 'characteristic';
    min?: number;
    max?: number;
    value?: number;
    pins: string[];
    conditions: string[];
    chunkId: string;
    quotation: string;
    limitations: string[];
};
