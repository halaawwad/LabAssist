CREATE SCHEMA IF NOT EXISTS labassist_wiring_rag;
CREATE TABLE IF NOT EXISTS labassist_wiring_rag.documents (
 id text PRIMARY KEY, source_url text NOT NULL, publisher text NOT NULL,title text NOT NULL,
 component text NOT NULL, variant text NOT NULL, revision text NOT NULL, media_type text NOT NULL,
 sha256 text NOT NULL CHECK(length(sha256)=64), retrieved_at timestamptz NOT NULL DEFAULT now(),
 license_status text NOT NULL, evidence_quality text NOT NULL, metadata jsonb NOT NULL,
 body bytea NOT NULL, UNIQUE(source_url,component,variant,revision,sha256)
);
CREATE TABLE IF NOT EXISTS labassist_wiring_rag.chunks (
 id text PRIMARY KEY, document_id text NOT NULL REFERENCES labassist_wiring_rag.documents(id),
 ordinal integer NOT NULL, page integer, section text NOT NULL, text_content text NOT NULL,
 structure jsonb NOT NULL, content_sha256 text NOT NULL,
 search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple',text_content)) STORED,
 UNIQUE(document_id,ordinal)
);
CREATE INDEX IF NOT EXISTS rag_chunks_fts ON labassist_wiring_rag.chunks USING gin(search_vector);
CREATE INDEX IF NOT EXISTS rag_document_identity ON labassist_wiring_rag.documents(component,variant,revision);
CREATE TABLE IF NOT EXISTS labassist_wiring_rag.embeddings (
 chunk_id text NOT NULL REFERENCES labassist_wiring_rag.chunks(id), provider_model text NOT NULL,
 dimensions integer NOT NULL CHECK(dimensions BETWEEN 1 AND 4096),content_sha256 text NOT NULL,
 embedding_data double precision[] NOT NULL, PRIMARY KEY(chunk_id,provider_model),
 CHECK(cardinality(embedding_data)=dimensions)
);
-- PostgreSQL without the optional package keeps exact retrieval; semantic readiness is explicit.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_available_extensions WHERE name='vector') THEN
  CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;
  EXECUTE 'ALTER TABLE labassist_wiring_rag.embeddings ADD COLUMN IF NOT EXISTS embedding public.vector';
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS labassist_wiring_rag.cache (
 key text PRIMARY KEY, kind text NOT NULL, payload jsonb NOT NULL,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS labassist_wiring_rag.candidates (
 id text PRIMARY KEY, component text NOT NULL, variant text NOT NULL,quantity text NOT NULL,
 rating_class text NOT NULL, unit text NOT NULL,payload jsonb NOT NULL,
 chunk_id text NOT NULL REFERENCES labassist_wiring_rag.chunks(id),
 status text NOT NULL CHECK(status IN ('candidate','contradiction','rejected')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS labassist_wiring_rag.promotions (
 id text PRIMARY KEY,candidate_id text NOT NULL REFERENCES labassist_wiring_rag.candidates(id),
 release_version text NOT NULL, reviewer text NOT NULL,evidence_review jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(candidate_id,release_version)
);
CREATE TABLE IF NOT EXISTS labassist_wiring_rag.api_budget (
 scope text NOT NULL, day date NOT NULL, requests integer NOT NULL,
 reserved_tokens bigint NOT NULL, PRIMARY KEY(scope,day)
);
CREATE OR REPLACE FUNCTION labassist_wiring_rag.preserve_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'RAG evidence history is immutable; append a new revision'; END $$;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='rag_documents_immutable') THEN
  CREATE TRIGGER rag_documents_immutable BEFORE UPDATE OR DELETE ON labassist_wiring_rag.documents FOR EACH ROW EXECUTE FUNCTION labassist_wiring_rag.preserve_history();
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='rag_candidates_immutable') THEN
  CREATE TRIGGER rag_candidates_immutable BEFORE UPDATE OR DELETE ON labassist_wiring_rag.candidates FOR EACH ROW EXECUTE FUNCTION labassist_wiring_rag.preserve_history();
 END IF;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA labassist_wiring_rag FROM PUBLIC;
ALTER TABLE labassist_wiring_rag.api_budget ADD COLUMN IF NOT EXISTS reserved_micro_usd bigint NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION labassist_wiring_rag.reserve_api(p_scope text,p_actor text,p_tokens bigint,p_micro bigint,p_requests integer,p_day_tokens bigint,p_day_micro bigint,p_month_micro bigint) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE item record; previous labassist_wiring_rag.api_budget%ROWTYPE;
BEGIN
 IF p_tokens<1 OR p_micro<0 OR p_requests<1 OR p_day_tokens<1 OR p_day_micro<1 OR p_month_micro<1 THEN RAISE EXCEPTION 'Invalid budget'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('labassist-electrical-api-budget'));
 FOR item IN SELECT * FROM (VALUES
  (p_scope||':day',(now() AT TIME ZONE 'UTC')::date,p_requests,p_day_tokens,p_day_micro),
  (p_scope||':month',date_trunc('month',now() AT TIME ZONE 'UTC')::date,p_requests*20,p_day_tokens*20,p_month_micro),
  (p_scope||':actor:'||p_actor,(now() AT TIME ZONE 'UTC')::date,LEAST(p_requests,3),LEAST(p_day_tokens,15000::bigint),p_day_micro)
 ) AS x(scope,day,max_requests,max_tokens,max_micro) LOOP
  SELECT * INTO previous FROM labassist_wiring_rag.api_budget WHERE scope=item.scope AND day=item.day;
  IF COALESCE(previous.requests,0)+1>item.max_requests OR COALESCE(previous.reserved_tokens,0)+p_tokens>item.max_tokens OR COALESCE(previous.reserved_micro_usd,0)+p_micro>item.max_micro THEN RAISE EXCEPTION 'API budget exceeded'; END IF;
  INSERT INTO labassist_wiring_rag.api_budget(scope,day,requests,reserved_tokens,reserved_micro_usd) VALUES(item.scope,item.day,1,p_tokens,p_micro)
   ON CONFLICT(scope,day) DO UPDATE SET requests=labassist_wiring_rag.api_budget.requests+1,reserved_tokens=labassist_wiring_rag.api_budget.reserved_tokens+p_tokens,reserved_micro_usd=labassist_wiring_rag.api_budget.reserved_micro_usd+p_micro;
 END LOOP;
 RETURN true;
END $$;
CREATE INDEX IF NOT EXISTS rag_embedding_content ON labassist_wiring_rag.embeddings(provider_model,content_sha256);
