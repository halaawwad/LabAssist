CREATE TABLE IF NOT EXISTS labassist_wiring_rag.candidate_reviews (
 id text PRIMARY KEY,candidate_id text NOT NULL REFERENCES labassist_wiring_rag.candidates(id),
 decision text NOT NULL CHECK(decision IN ('rejected','requires_revision')),
 reason text NOT NULL,reviewer text NOT NULL,evidence jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rag_candidate_review_lookup ON labassist_wiring_rag.candidate_reviews(candidate_id);
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='rag_candidate_reviews_immutable') THEN
 CREATE TRIGGER rag_candidate_reviews_immutable BEFORE UPDATE OR DELETE ON labassist_wiring_rag.candidate_reviews FOR EACH ROW EXECUTE FUNCTION labassist_wiring_rag.preserve_history();
 END IF; END $$;
REVOKE ALL ON labassist_wiring_rag.candidate_reviews FROM PUBLIC;
