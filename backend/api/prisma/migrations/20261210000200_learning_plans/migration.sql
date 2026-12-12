BEGIN;
SET LOCAL search_path=labassist_student,pg_temp;

-- 1. Learning Hub notifications use the shared notification pipeline (one event, one inbox row per recipient).
--    Constraint and guard definitions are extended in place so kinds added by other migrations are kept.
ALTER TABLE notification_events ADD COLUMN learning_workspace_id uuid REFERENCES learning_workspaces(id);
DO $$
DECLARE def text; fn text;
BEGIN
 SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conname='notification_kind_source' AND conrelid='labassist_student.notification_events'::regclass;
 IF def IS NULL OR position('ARRAY[' IN def)=0 THEN RAISE EXCEPTION 'notification_kind_source has an unexpected shape'; END IF;
 EXECUTE 'ALTER TABLE labassist_student.notification_events DROP CONSTRAINT notification_kind_source, ADD CONSTRAINT notification_kind_source '||replace(def,'ARRAY[','ARRAY[''LEARNING_HUB''::text, ');
 SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conname='notification_source_count' AND conrelid='labassist_student.notification_events'::regclass;
 IF def IS NULL OR position('num_nonnulls(' IN def)=0 THEN RAISE EXCEPTION 'notification_source_count has an unexpected shape'; END IF;
 EXECUTE 'ALTER TABLE labassist_student.notification_events DROP CONSTRAINT notification_source_count, ADD CONSTRAINT notification_source_count '||replace(def,'num_nonnulls(','num_nonnulls(learning_workspace_id, ');
 fn := pg_get_functiondef('labassist_student.notification_recipient_guard'::regproc);
 IF (length(fn)-length(replace(fn,'END CASE;','')))/9<>1 THEN RAISE EXCEPTION 'notification_recipient_guard has an unexpected shape'; END IF;
 EXECUTE replace(fn,'END CASE;',E'WHEN ''LEARNING_HUB'' THEN SELECT team_member(NEW.recipient_id,w.project_id) INTO allowed FROM learning_workspaces w WHERE w.id=event.learning_workspace_id;\n END CASE;');
END $$;
ALTER TABLE notification_events ADD CONSTRAINT notification_source_learning CHECK((kind='LEARNING_HUB')=(learning_workspace_id IS NOT NULL));
CREATE INDEX notification_events_learning_idx ON notification_events(learning_workspace_id) WHERE learning_workspace_id IS NOT NULL;
-- Batch 1 kept a separate inbox; it is replaced by the shared one above (no duplicate notifications).
DROP TABLE learning_hub_notifications;

-- 2. AI usage ledger with budget reservations.
CREATE TABLE learning_ai_usage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES learning_workspaces(id),
 account_id uuid NOT NULL REFERENCES accounts(id),
 purpose text NOT NULL CONSTRAINT learning_ai_usage_purpose CHECK(purpose IN ('PLAN_GENERATE','PLAN_DISCUSS','PLAN_RESCHEDULE')),
 provider text NOT NULL,
 model text NOT NULL,
 status text NOT NULL DEFAULT 'RESERVED' CONSTRAINT learning_ai_usage_status CHECK(status IN ('RESERVED','SUCCEEDED','FAILED')),
 reserved_usd numeric(12,6) NOT NULL CONSTRAINT learning_ai_usage_reserved CHECK(reserved_usd>=0),
 cost_usd numeric(12,6) CONSTRAINT learning_ai_usage_cost CHECK(cost_usd>=0),
 input_tokens integer CONSTRAINT learning_ai_usage_input CHECK(input_tokens>=0),
 output_tokens integer CONSTRAINT learning_ai_usage_output CHECK(output_tokens>=0),
 error_code text,
 created_at timestamptz NOT NULL DEFAULT now(),
 settled_at timestamptz,
 CONSTRAINT learning_ai_usage_settled CHECK((status='RESERVED')=(settled_at IS NULL) AND (status='RESERVED' OR cost_usd IS NOT NULL))
);
CREATE INDEX learning_ai_usage_created_idx ON learning_ai_usage(created_at);
CREATE INDEX learning_ai_usage_workspace_idx ON learning_ai_usage(workspace_id,created_at);

-- 3. Weekly plans: at most one draft and one approved plan per workspace, no version history.
CREATE TABLE learning_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES learning_workspaces(id),
 status text NOT NULL DEFAULT 'DRAFT' CONSTRAINT learning_plan_status CHECK(status IN ('DRAFT','APPROVED')),
 summary text NOT NULL DEFAULT '' CONSTRAINT learning_plan_summary CHECK(length(summary)<=4000),
 starts_on date NOT NULL,
 ends_on date NOT NULL,
 sources jsonb NOT NULL DEFAULT '[]' CONSTRAINT learning_plan_sources CHECK(jsonb_typeof(sources)='array'),
 reschedule_proposal jsonb,
 reschedule_proposed_by uuid REFERENCES accounts(id),
 reschedule_proposed_at timestamptz,
 replace_token_hash text,
 replace_token_expires_at timestamptz,
 revision integer NOT NULL DEFAULT 0,
 created_by uuid NOT NULL REFERENCES accounts(id),
 updated_by uuid NOT NULL REFERENCES accounts(id),
 approved_by uuid REFERENCES accounts(id),
 approved_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT learning_plan_dates CHECK(ends_on>starts_on),
 CONSTRAINT learning_plan_approval CHECK((status='APPROVED')=(approved_at IS NOT NULL) AND (approved_at IS NULL)=(approved_by IS NULL)),
 CONSTRAINT learning_plan_proposal CHECK(num_nulls(reschedule_proposal,reschedule_proposed_by,reschedule_proposed_at) IN (0,3) AND (reschedule_proposal IS NULL OR status='APPROVED')),
 CONSTRAINT learning_plan_replace_token CHECK((replace_token_hash IS NULL)=(replace_token_expires_at IS NULL) AND (replace_token_hash IS NULL OR status='DRAFT'))
);
CREATE UNIQUE INDEX learning_plans_one_draft ON learning_plans(workspace_id) WHERE status='DRAFT';
CREATE UNIQUE INDEX learning_plans_one_approved ON learning_plans(workspace_id) WHERE status='APPROVED';

CREATE TABLE learning_plan_weeks (
 plan_id uuid NOT NULL REFERENCES learning_plans(id) ON DELETE CASCADE,
 week_number integer NOT NULL CONSTRAINT learning_plan_week_number CHECK(week_number BETWEEN 1 AND 60),
 starts_on date NOT NULL,
 ends_on date NOT NULL,
 goal text NOT NULL DEFAULT '' CONSTRAINT learning_plan_week_goal CHECK(length(goal)<=500),
 milestone text NOT NULL DEFAULT '' CONSTRAINT learning_plan_week_milestone CHECK(length(milestone)<=300),
 PRIMARY KEY(plan_id,week_number),
 CONSTRAINT learning_plan_week_dates CHECK(ends_on>=starts_on)
);

CREATE TABLE learning_plan_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plan_id uuid NOT NULL,
 week_number integer NOT NULL,
 task_key text NOT NULL CONSTRAINT learning_plan_task_key CHECK(task_key ~ '^T[0-9]{1,3}$'),
 title text NOT NULL CONSTRAINT learning_plan_task_title CHECK(length(btrim(title)) BETWEEN 1 AND 200),
 description text NOT NULL DEFAULT '' CONSTRAINT learning_plan_task_description CHECK(length(description)<=2000),
 category text NOT NULL CONSTRAINT learning_plan_task_category CHECK(category IN ('DESIGN','PROCUREMENT','HARDWARE','FIRMWARE','INTEGRATION','TESTING','DEBUGGING','DOCUMENTATION','DEFENSE')),
 depends_on text[] NOT NULL DEFAULT '{}',
 estimated_hours numeric(5,1) CONSTRAINT learning_plan_task_hours CHECK(estimated_hours>0 AND estimated_hours<=80),
 learning_focus text NOT NULL DEFAULT '' CONSTRAINT learning_plan_task_learning CHECK(length(learning_focus)<=1000),
 source_refs text[] NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'TODO' CONSTRAINT learning_plan_task_status CHECK(status IN ('TODO','IN_PROGRESS','DONE')),
 completed_at timestamptz,
 completed_by uuid REFERENCES accounts(id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(plan_id,week_number) REFERENCES learning_plan_weeks(plan_id,week_number) ON DELETE CASCADE,
 CONSTRAINT learning_plan_task_unique UNIQUE(plan_id,task_key),
 CONSTRAINT learning_plan_task_done CHECK((status='DONE')=(completed_at IS NOT NULL) AND (completed_at IS NULL)=(completed_by IS NULL))
);
CREATE INDEX learning_plan_tasks_plan_idx ON learning_plan_tasks(plan_id,week_number);

CREATE TABLE learning_plan_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plan_id uuid NOT NULL REFERENCES learning_plans(id) ON DELETE CASCADE,
 author_id uuid REFERENCES accounts(id),
 role text NOT NULL CONSTRAINT learning_plan_message_role CHECK(role IN ('MEMBER','ASSISTANT')),
 body text NOT NULL CONSTRAINT learning_plan_message_body CHECK(length(btrim(body)) BETWEEN 1 AND 4000),
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT learning_plan_message_author CHECK((role='MEMBER')=(author_id IS NOT NULL))
);
CREATE INDEX learning_plan_messages_plan_idx ON learning_plan_messages(plan_id,created_at);

-- Approved plans: task content and completed work are immutable; only status and unfinished scheduling change.
CREATE FUNCTION learning_plan_task_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE plan_status text;
BEGIN
 SELECT status INTO plan_status FROM learning_plans WHERE id=OLD.plan_id;
 IF plan_status='APPROVED' THEN
  IF ROW(NEW.plan_id,NEW.task_key,NEW.title,NEW.description,NEW.category,NEW.depends_on,NEW.estimated_hours,NEW.learning_focus,NEW.source_refs)
     IS DISTINCT FROM ROW(OLD.plan_id,OLD.task_key,OLD.title,OLD.description,OLD.category,OLD.depends_on,OLD.estimated_hours,OLD.learning_focus,OLD.source_refs) THEN
   RAISE EXCEPTION 'Approved plan task content is preserved';
  END IF;
  IF OLD.status='DONE' AND NEW.week_number<>OLD.week_number THEN RAISE EXCEPTION 'Completed work cannot be rescheduled'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER learning_plan_task_guard BEFORE UPDATE ON learning_plan_tasks FOR EACH ROW EXECUTE FUNCTION learning_plan_task_guard();

REVOKE ALL ON learning_ai_usage,learning_plans,learning_plan_weeks,learning_plan_tasks,learning_plan_messages FROM PUBLIC;
REVOKE ALL ON FUNCTION learning_plan_task_guard() FROM PUBLIC;
COMMIT;
