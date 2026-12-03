-- Keep editable copies private while the published weekly snapshot stays unchanged.
CREATE TABLE labassist_student.weekly_editable_drafts (
 document_id uuid PRIMARY KEY REFERENCES labassist_student.report_documents(id),
 base_revision integer NOT NULL CHECK(base_revision>=0),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object'),
 updated_by uuid NOT NULL REFERENCES labassist_student.accounts(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE labassist_student.weekly_edit_requests (
 document_id uuid NOT NULL REFERENCES labassist_student.report_documents(id),
 request_key uuid NOT NULL,
 actor_id uuid NOT NULL REFERENCES labassist_student.accounts(id),
 input_payload jsonb NOT NULL,
 submission_id uuid NOT NULL REFERENCES labassist_student.report_submissions(id),
 PRIMARY KEY(document_id,request_key)
);
REVOKE ALL ON labassist_student.weekly_editable_drafts,labassist_student.weekly_edit_requests FROM PUBLIC;
