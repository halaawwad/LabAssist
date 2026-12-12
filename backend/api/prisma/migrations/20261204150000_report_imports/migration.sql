-- Uploaded originals are immutable and referenced by versioned report content.
CREATE TABLE labassist_student.report_imports (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES labassist_student.projects(id),
 kind text NOT NULL CHECK(kind IN ('FINAL','PRESENTATION')),
 uploaded_by uuid NOT NULL REFERENCES labassist_student.accounts(id),
 original_name text NOT NULL, mime_type text NOT NULL, sha256 char(64) NOT NULL,
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 25000000),
 page_count integer NOT NULL CHECK(page_count BETWEEN 1 AND 500),
 content bytea NOT NULL, text_content text NOT NULL, sections jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(octet_length(content)=byte_size)
);
CREATE FUNCTION labassist_student.report_import_immutable() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Imported originals are immutable'; END$$;
CREATE TRIGGER report_import_immutable BEFORE UPDATE OR DELETE ON labassist_student.report_imports FOR EACH ROW EXECUTE FUNCTION labassist_student.report_import_immutable();
