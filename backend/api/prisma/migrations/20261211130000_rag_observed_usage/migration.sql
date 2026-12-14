CREATE TABLE IF NOT EXISTS labassist_wiring_rag.api_call_events (
 id text PRIMARY KEY,call_id text NOT NULL,scope text NOT NULL,actor_hash text NOT NULL,
 event text NOT NULL,model text NOT NULL,request_id text,status integer,
 prompt_tokens integer,completion_tokens integer,cached_tokens integer,cost_usd numeric(14,9),
 error_code text,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rag_observed_usage_scope ON labassist_wiring_rag.api_call_events(scope,created_at);
REVOKE ALL ON labassist_wiring_rag.api_call_events FROM PUBLIC;
