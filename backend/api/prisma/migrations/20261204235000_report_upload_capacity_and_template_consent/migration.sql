-- Forward migration: preserve existing immutable uploaded files and their checksums.
ALTER TABLE labassist_student.report_imports DROP CONSTRAINT report_imports_byte_size_check;
ALTER TABLE labassist_student.report_imports ADD CONSTRAINT report_imports_byte_size_check CHECK(byte_size BETWEEN 1 AND 100000000);
CREATE TABLE labassist_student.project_template_permissions (
 project_id uuid PRIMARY KEY REFERENCES labassist_student.projects(id),
 allowed boolean NOT NULL DEFAULT false,
 consented_by uuid NOT NULL REFERENCES labassist_student.accounts(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
