BEGIN;
SET LOCAL search_path=labassist_student,pg_temp;

-- Sprint 8 Batch 5: reviewer-only AI feedback on the existing final report and presentation editors.
-- AI usage stays on the Learning Hub budget ledger with two new purposes. Reviews do not require a Learning Hub
-- workspace: such usage is scoped to the official project instead (same monthly budget, per-project daily limit).
ALTER TABLE learning_ai_usage DROP CONSTRAINT learning_ai_usage_purpose,
 ADD CONSTRAINT learning_ai_usage_purpose CHECK(purpose IN ('PLAN_GENERATE','PLAN_DISCUSS','PLAN_RESCHEDULE','LESSON_GENERATE','MENTOR_CHAT','MENTOR_TROUBLESHOOT','REPORT_REVIEW','PRESENTATION_REVIEW'));
ALTER TABLE learning_ai_usage ALTER COLUMN workspace_id DROP NOT NULL,
 ADD COLUMN project_id uuid REFERENCES projects(id),
 ADD CONSTRAINT learning_ai_usage_scope CHECK(workspace_id IS NOT NULL OR project_id IS NOT NULL);
CREATE INDEX learning_ai_usage_project_idx ON learning_ai_usage(project_id,created_at) WHERE project_id IS NOT NULL;

-- Read-only feedback records. They never reference report versions, submissions, feedback or checklists,
-- so AI review stays separate from supervisor assessment; the reviewed document is never modified.
CREATE TABLE learning_document_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 -- Learning Hub workspace whose context was used, if any.
 workspace_id uuid REFERENCES learning_workspaces(id),
 document_id uuid NOT NULL REFERENCES report_documents(id),
 kind text NOT NULL CONSTRAINT learning_document_review_kind CHECK(kind IN ('FINAL','PRESENTATION')),
 document_revision integer NOT NULL CONSTRAINT learning_document_review_revision CHECK(document_revision>=0),
 requested_by uuid NOT NULL REFERENCES accounts(id),
 result jsonb NOT NULL CONSTRAINT learning_document_review_result CHECK(jsonb_typeof(result)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX learning_document_reviews_document_idx ON learning_document_reviews(document_id,created_at DESC);
COMMIT;
