CREATE TABLE IF NOT EXISTS labassist_wiring_rag.extraction_observations (
 call_id text PRIMARY KEY,model text NOT NULL,output jsonb NOT NULL,accepted_count integer NOT NULL,rejected_count integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON labassist_wiring_rag.extraction_observations FROM PUBLIC;
