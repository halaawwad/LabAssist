CREATE TABLE IF NOT EXISTS labassist_wiring_rag.document_reviews (
 id text PRIMARY KEY,document_id text NOT NULL REFERENCES labassist_wiring_rag.documents(id),
 disposition text NOT NULL CHECK(disposition IN ('excluded','eligible')),
 reason text NOT NULL,reviewer text NOT NULL,source_sha256 text NOT NULL CHECK(length(source_sha256)=64),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rag_document_review_latest ON labassist_wiring_rag.document_reviews(document_id,created_at DESC,id DESC);
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='rag_document_reviews_immutable') THEN
 CREATE TRIGGER rag_document_reviews_immutable BEFORE UPDATE OR DELETE ON labassist_wiring_rag.document_reviews FOR EACH ROW EXECUTE FUNCTION labassist_wiring_rag.preserve_history();
 END IF; END $$;
REVOKE ALL ON labassist_wiring_rag.document_reviews FROM PUBLIC;
