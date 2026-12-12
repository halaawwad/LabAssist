-- Named, immutable draft snapshots are separate from the full edit history.
CREATE TABLE labassist_student.report_saved_drafts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version_id uuid NOT NULL REFERENCES labassist_student.report_versions(id),
 name varchar(120) NOT NULL CHECK (length(trim(name)) > 0),
 created_by uuid NOT NULL REFERENCES labassist_student.accounts(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX report_saved_drafts_version_idx ON labassist_student.report_saved_drafts(version_id);
