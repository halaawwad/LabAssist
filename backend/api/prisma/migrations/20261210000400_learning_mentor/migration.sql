BEGIN;
SET LOCAL search_path=labassist_student,pg_temp;

-- Sprint 8 Batch 4: AI mentor conversations (chat and troubleshooting) and immutable notes.
-- Only Sprint 8 objects change; original tables are untouched (photos reuse the shared `files` store).
ALTER TABLE learning_ai_usage DROP CONSTRAINT learning_ai_usage_purpose,
 ADD CONSTRAINT learning_ai_usage_purpose CHECK(purpose IN ('PLAN_GENERATE','PLAN_DISCUSS','PLAN_RESCHEDULE','LESSON_GENERATE','MENTOR_CHAT','MENTOR_TROUBLESHOOT'));

CREATE TABLE learning_mentor_conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES learning_workspaces(id),
 owner_id uuid NOT NULL REFERENCES accounts(id),
 task_id uuid REFERENCES learning_plan_tasks(id) ON DELETE SET NULL,
 task_label text NOT NULL DEFAULT '' CONSTRAINT learning_mentor_task_label CHECK(length(task_label)<=220),
 title text NOT NULL CONSTRAINT learning_mentor_title CHECK(length(btrim(title)) BETWEEN 1 AND 160),
 visibility text NOT NULL DEFAULT 'PRIVATE' CONSTRAINT learning_mentor_visibility CHECK(visibility IN ('PRIVATE','SHARED')),
 shared_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT learning_mentor_shared_state CHECK((visibility='SHARED')=(shared_at IS NOT NULL))
);
CREATE INDEX learning_mentor_conversations_ws_idx ON learning_mentor_conversations(workspace_id,updated_at DESC);

CREATE TABLE learning_mentor_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES learning_mentor_conversations(id),
 role text NOT NULL CONSTRAINT learning_mentor_message_role CHECK(role IN ('MEMBER','ASSISTANT')),
 author_id uuid REFERENCES accounts(id),
 reply_to uuid REFERENCES learning_mentor_messages(id),
 mode text NOT NULL DEFAULT 'CHAT' CONSTRAINT learning_mentor_message_mode CHECK(mode IN ('CHAT','TROUBLESHOOT')),
 body text NOT NULL CONSTRAINT learning_mentor_message_body CHECK(length(btrim(body)) BETWEEN 1 AND 8000),
 code text NOT NULL DEFAULT '' CONSTRAINT learning_mentor_message_code CHECK(length(code)<=20000),
 serial_log text NOT NULL DEFAULT '' CONSTRAINT learning_mentor_message_log CHECK(length(serial_log)<=20000),
 analysis jsonb,
 sources jsonb NOT NULL DEFAULT '[]' CONSTRAINT learning_mentor_message_sources CHECK(jsonb_typeof(sources)='array'),
 client_key text CONSTRAINT learning_mentor_client_key CHECK(client_key ~ '^[A-Za-z0-9_-]{8,64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT learning_mentor_message_author CHECK((role='MEMBER')=(author_id IS NOT NULL) AND (role='ASSISTANT')=(reply_to IS NOT NULL)),
 CONSTRAINT learning_mentor_client_unique UNIQUE(conversation_id,client_key),
 -- One stored answer per member message, even if two members ask for it at once.
 CONSTRAINT learning_mentor_one_reply UNIQUE(reply_to)
);
CREATE INDEX learning_mentor_messages_conv_idx ON learning_mentor_messages(conversation_id,created_at);

CREATE TABLE learning_mentor_attachments (
 message_id uuid NOT NULL REFERENCES learning_mentor_messages(id),
 file_id uuid NOT NULL REFERENCES files(id),
 PRIMARY KEY(message_id,file_id)
);

-- Notes keep the exact saved text and its original sources; only sharing with the team may change.
CREATE TABLE learning_notes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES learning_workspaces(id),
 owner_id uuid NOT NULL REFERENCES accounts(id),
 source_message_id uuid NOT NULL REFERENCES learning_mentor_messages(id),
 excerpt text NOT NULL CONSTRAINT learning_note_excerpt CHECK(length(btrim(excerpt)) BETWEEN 1 AND 8000),
 sources jsonb NOT NULL DEFAULT '[]' CONSTRAINT learning_note_sources CHECK(jsonb_typeof(sources)='array'),
 visibility text NOT NULL DEFAULT 'PRIVATE' CONSTRAINT learning_note_visibility CHECK(visibility IN ('PRIVATE','SHARED')),
 shared_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT learning_note_shared_state CHECK((visibility='SHARED')=(shared_at IS NOT NULL))
);
CREATE INDEX learning_notes_ws_idx ON learning_notes(workspace_id,created_at DESC);

-- Messages and notes are immutable records; conversations and notes may only become shared, never private again.
CREATE FUNCTION learning_mentor_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Learning mentor records are preserved'; END IF;
 IF TG_TABLE_NAME='learning_mentor_messages' THEN RAISE EXCEPTION 'Mentor messages are immutable'; END IF;
 IF TG_TABLE_NAME='learning_notes' THEN
  IF ROW(NEW.workspace_id,NEW.owner_id,NEW.source_message_id,NEW.excerpt,NEW.sources,NEW.created_at)
     IS DISTINCT FROM ROW(OLD.workspace_id,OLD.owner_id,OLD.source_message_id,OLD.excerpt,OLD.sources,OLD.created_at) THEN
   RAISE EXCEPTION 'Notes are immutable';
  END IF;
 ELSIF ROW(NEW.workspace_id,NEW.owner_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.workspace_id,OLD.owner_id,OLD.created_at) THEN
  RAISE EXCEPTION 'Conversation ownership is preserved';
 END IF;
 IF OLD.visibility='SHARED' AND NEW.visibility<>'SHARED' THEN RAISE EXCEPTION 'Shared content stays shared'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER learning_mentor_messages_guard BEFORE UPDATE OR DELETE ON learning_mentor_messages FOR EACH ROW EXECUTE FUNCTION learning_mentor_guard();
CREATE TRIGGER learning_mentor_conversations_guard BEFORE UPDATE OR DELETE ON learning_mentor_conversations FOR EACH ROW EXECUTE FUNCTION learning_mentor_guard();
CREATE TRIGGER learning_notes_guard BEFORE UPDATE OR DELETE ON learning_notes FOR EACH ROW EXECUTE FUNCTION learning_mentor_guard();

REVOKE ALL ON learning_mentor_conversations,learning_mentor_messages,learning_mentor_attachments,learning_notes FROM PUBLIC;
REVOKE ALL ON FUNCTION learning_mentor_guard() FROM PUBLIC;
COMMIT;
