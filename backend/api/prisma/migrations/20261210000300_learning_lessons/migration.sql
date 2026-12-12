BEGIN;
SET LOCAL search_path=labassist_student,pg_temp;

-- Sprint 8 Batch 3. Only Sprint 8 objects change; original tables are untouched.
-- Lesson generation is metered by the same AI usage ledger and budgets as planning.
ALTER TABLE learning_ai_usage DROP CONSTRAINT learning_ai_usage_purpose,
 ADD CONSTRAINT learning_ai_usage_purpose CHECK(purpose IN ('PLAN_GENERATE','PLAN_DISCUSS','PLAN_RESCHEDULE','LESSON_GENERATE'));

-- On-demand topic lessons, generated once per workspace and topic and reused by every member.
-- The unique key plus the generation lease deduplicates concurrent requests for the same topic.
CREATE TABLE learning_topic_lessons (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES learning_workspaces(id),
 topic_key text NOT NULL CONSTRAINT learning_topic_lesson_key CHECK(topic_key ~ '^[a-z]+-[0-9a-f]{16}$'),
 title text NOT NULL CONSTRAINT learning_topic_lesson_title CHECK(length(btrim(title)) BETWEEN 1 AND 200),
 status text NOT NULL DEFAULT 'GENERATING' CONSTRAINT learning_topic_lesson_status CHECK(status IN ('GENERATING','READY','FAILED')),
 content jsonb,
 sources jsonb NOT NULL DEFAULT '[]' CONSTRAINT learning_topic_lesson_sources CHECK(jsonb_typeof(sources)='array'),
 error_code text,
 lease_token uuid,
 lease_expires_at timestamptz,
 requested_by uuid NOT NULL REFERENCES accounts(id),
 generated_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT learning_topic_lesson_unique UNIQUE(workspace_id,topic_key),
 CONSTRAINT learning_topic_lesson_ready CHECK((status='READY')=(content IS NOT NULL AND generated_at IS NOT NULL)),
 CONSTRAINT learning_topic_lesson_lease CHECK((status='GENERATING')=(lease_token IS NOT NULL AND lease_expires_at IS NOT NULL))
);

REVOKE ALL ON learning_topic_lessons FROM PUBLIC;
COMMIT;
