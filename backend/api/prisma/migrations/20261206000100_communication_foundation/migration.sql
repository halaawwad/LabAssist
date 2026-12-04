SET search_path=labassist_student,public;

-- Existing PROJECT conversations remain untouched. New GROUP rows can represent
-- manual groups or the two future project-derived groups without duplicating chats.
ALTER TABLE conversations ADD COLUMN group_scope TEXT;
ALTER TABLE conversations ADD COLUMN group_project_id UUID REFERENCES projects(id);
ALTER TABLE conversations ADD COLUMN group_supervisor_id UUID REFERENCES accounts(id);
ALTER TABLE conversations DROP CONSTRAINT conversations_kind_check;
ALTER TABLE conversations ADD CONSTRAINT conversations_kind_check CHECK (kind IN ('SELF','DIRECT','PROJECT','GROUP'));
ALTER TABLE conversations DROP CONSTRAINT conversations_check5;
ALTER TABLE conversations ADD CONSTRAINT conversations_group_name_check CHECK (kind IN ('PROJECT','GROUP') OR (name='' AND photo_file_id IS NULL));
ALTER TABLE conversations ADD CONSTRAINT conversations_group_scope_check CHECK (
  (kind <> 'GROUP' AND group_scope IS NULL AND group_project_id IS NULL AND group_supervisor_id IS NULL) OR
  (kind = 'GROUP' AND group_scope IS NOT NULL AND ((group_scope = 'MANUAL' AND group_project_id IS NULL AND group_supervisor_id IS NULL) OR
    (group_scope = 'PROJECT_STUDENTS' AND group_project_id IS NOT NULL AND group_supervisor_id IS NULL) OR
    (group_scope = 'PROJECT_SUPERVISOR' AND group_project_id IS NOT NULL AND group_supervisor_id IS NOT NULL)))
);
CREATE UNIQUE INDEX conversation_student_group ON conversations(group_project_id) WHERE group_scope='PROJECT_STUDENTS';
CREATE UNIQUE INDEX conversation_supervisor_group ON conversations(group_project_id,group_supervisor_id) WHERE group_scope='PROJECT_SUPERVISOR';

-- Existing immutable messages, attachments and read cursors remain authoritative.
ALTER TABLE chat_messages ADD CONSTRAINT chat_message_sender_identity UNIQUE(id,sender_id);
CREATE TABLE chat_message_edits (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), message_id UUID NOT NULL, sender_id UUID NOT NULL,
 body TEXT NOT NULL CHECK(length(body)<=30000), created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(message_id,sender_id) REFERENCES chat_messages(id,sender_id)
);
CREATE INDEX chat_message_edit_history ON chat_message_edits(message_id,created_at DESC,id DESC);
CREATE TABLE chat_message_deletions (
 message_id UUID PRIMARY KEY, sender_id UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(message_id,sender_id) REFERENCES chat_messages(id,sender_id)
);
CREATE TABLE chat_message_hidden (
 message_id UUID NOT NULL, conversation_id UUID NOT NULL, account_id UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(message_id,account_id), FOREIGN KEY(message_id,conversation_id) REFERENCES chat_messages(id,conversation_id),
 FOREIGN KEY(conversation_id,account_id) REFERENCES conversation_members(conversation_id,account_id)
);
CREATE INDEX chat_hidden_account ON chat_message_hidden(account_id,conversation_id);
CREATE TABLE chat_message_reactions (
 message_id UUID NOT NULL, conversation_id UUID NOT NULL, account_id UUID NOT NULL,
 reaction TEXT NOT NULL CHECK(length(reaction) BETWEEN 1 AND 64), created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(message_id,account_id,reaction), FOREIGN KEY(message_id,conversation_id) REFERENCES chat_messages(id,conversation_id),
 FOREIGN KEY(conversation_id,account_id) REFERENCES conversation_members(conversation_id,account_id)
);
CREATE TABLE chat_message_pins (
 message_id UUID PRIMARY KEY, conversation_id UUID NOT NULL, pinned_by UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(message_id,conversation_id) REFERENCES chat_messages(id,conversation_id),
 FOREIGN KEY(conversation_id,pinned_by) REFERENCES conversation_members(conversation_id,account_id)
);
CREATE INDEX chat_pins_conversation ON chat_message_pins(conversation_id,created_at DESC);
ALTER TABLE chat_message_files ADD COLUMN attachment_kind TEXT NOT NULL DEFAULT 'FILE' CHECK(attachment_kind IN ('FILE','VOICE'));
ALTER TABLE chat_message_files ADD COLUMN duration_ms INT CHECK(duration_ms IS NULL OR (attachment_kind='VOICE' AND duration_ms>=0));

CREATE FUNCTION communication_active_member(actor UUID, conversation UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM conversation_members m JOIN accounts a ON a.id=m.account_id
  WHERE m.conversation_id=conversation AND m.account_id=actor AND m.active AND a.status='ACTIVE')
$$;
-- Extend the existing authorization functions only for the new GROUP kind;
-- direct, self and legacy project conversations keep their current behavior.
CREATE OR REPLACE FUNCTION conversation_access(actor UUID,conversation UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM conversations c WHERE c.id=conversation AND CASE c.kind
  WHEN 'SELF' THEN c.owner_id=actor WHEN 'DIRECT' THEN actor IN (c.peer_low,c.peer_high)
  WHEN 'GROUP' THEN communication_active_member(actor,c.id)
  ELSE team_member(actor,c.project_id) OR project_supervisor(actor,c.project_id) END)
$$;
CREATE OR REPLACE FUNCTION conversation_writable(actor UUID,conversation UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM conversations c WHERE c.id=conversation AND c.kind='GROUP')
  THEN communication_active_member(actor,conversation)
  ELSE (communication_actor(actor) OR equipment_conversation_actor(actor,conversation)) AND conversation_access(actor,conversation) AND NOT EXISTS(
   SELECT 1 FROM conversations c JOIN projects p ON p.id=c.project_id WHERE c.id=conversation AND p.status IN ('COMPLETED','ARCHIVED')) END
$$;
CREATE OR REPLACE FUNCTION conversation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Conversation history cannot be deleted'; END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.id,NEW.kind,NEW.project_id,NEW.owner_id,NEW.peer_low,NEW.peer_high,NEW.created_by,NEW.created_at,NEW.group_scope,NEW.group_project_id,NEW.group_supervisor_id) IS DISTINCT FROM
    ROW(OLD.id,OLD.kind,OLD.project_id,OLD.owner_id,OLD.peer_low,OLD.peer_high,OLD.created_by,OLD.created_at,OLD.group_scope,OLD.group_project_id,OLD.group_supervisor_id)
  THEN RAISE EXCEPTION 'Conversation identity is immutable'; END IF;
  NEW.revision=OLD.revision+1;NEW.updated_at=clock_timestamp();
 ELSE
  IF NEW.kind='SELF' AND NEW.created_by<>NEW.owner_id OR NEW.kind='DIRECT' AND NEW.created_by NOT IN (NEW.peer_low,NEW.peer_high)
  THEN RAISE EXCEPTION 'Conversation creator must be a participant'; END IF;
  IF NEW.kind='GROUP' AND NOT EXISTS(SELECT 1 FROM accounts WHERE id=NEW.created_by AND status='ACTIVE') THEN RAISE EXCEPTION 'Active group creator required'; END IF;
  IF NEW.kind NOT IN ('PROJECT','GROUP') AND NOT communication_actor(NEW.created_by) THEN RAISE EXCEPTION 'Registered communication account required'; END IF;
  IF NEW.kind='DIRECT' AND (NOT communication_actor(NEW.peer_low) OR NOT communication_actor(NEW.peer_high)) AND NOT equipment_reminder_pair(NEW.peer_low,NEW.peer_high,true) THEN RAISE EXCEPTION 'Registered recipient required'; END IF;
  IF NEW.kind='PROJECT' AND NOT EXISTS(SELECT 1 FROM projects WHERE id=NEW.project_id AND formed_by=NEW.created_by) THEN RAISE EXCEPTION 'Project conversation identity invalid'; END IF;
 END IF;
 IF NEW.photo_file_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM files f WHERE f.id=NEW.photo_file_id AND f.status='READY'
  AND f.mime_type LIKE 'image/%' AND conversation_access(f.uploaded_by,NEW.id)) THEN RAISE EXCEPTION 'Group photo must be a ready participant image'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION communication_entry_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE actor UUID; thread UUID;
BEGIN
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF TG_TABLE_NAME IN ('chat_message_edits','chat_message_deletions') THEN
  actor:=NEW.sender_id; SELECT conversation_id INTO thread FROM chat_messages WHERE id=NEW.message_id;
 ELSIF TG_TABLE_NAME='chat_message_pins' THEN actor:=NEW.pinned_by; thread:=NEW.conversation_id;
 ELSE actor:=NEW.account_id; thread:=NEW.conversation_id; END IF;
 IF NOT communication_active_member(actor,thread) THEN RAISE EXCEPTION 'Active conversation membership required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER chat_edit_member BEFORE INSERT ON chat_message_edits FOR EACH ROW EXECUTE FUNCTION communication_entry_guard();
CREATE TRIGGER chat_delete_member BEFORE INSERT ON chat_message_deletions FOR EACH ROW EXECUTE FUNCTION communication_entry_guard();
CREATE TRIGGER chat_hide_member BEFORE INSERT OR UPDATE ON chat_message_hidden FOR EACH ROW EXECUTE FUNCTION communication_entry_guard();
CREATE TRIGGER chat_reaction_member BEFORE INSERT OR UPDATE ON chat_message_reactions FOR EACH ROW EXECUTE FUNCTION communication_entry_guard();
CREATE TRIGGER chat_pin_member BEFORE INSERT OR UPDATE ON chat_message_pins FOR EACH ROW EXECUTE FUNCTION communication_entry_guard();
CREATE TRIGGER immutable_chat_edit BEFORE UPDATE OR DELETE ON chat_message_edits FOR EACH ROW EXECUTE FUNCTION communication_immutable();
CREATE TRIGGER immutable_chat_delete BEFORE UPDATE OR DELETE ON chat_message_deletions FOR EACH ROW EXECUTE FUNCTION communication_immutable();
