-- Exact, source-backed archived files persist in PostgreSQL alongside their extracted review text.
CREATE TABLE labassist_student.project_source_documents (
 project_id UUID NOT NULL REFERENCES labassist_student.projects(id),kind TEXT NOT NULL CHECK(kind IN ('FINAL','PRESENTATION')),
 source_url TEXT NOT NULL,original_name TEXT NOT NULL,mime_type TEXT NOT NULL,sha256 CHAR(64) NOT NULL,
 byte_size INTEGER NOT NULL CHECK(byte_size>0 AND byte_size<=25000000),page_count INTEGER NOT NULL CHECK(page_count>0),
 content BYTEA NOT NULL,text_content TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,kind),CHECK(octet_length(content)=byte_size));
