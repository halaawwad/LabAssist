SET search_path=labassist_student,public;
-- Events carry invalidation identifiers only; message content remains in authorized APIs.
CREATE TABLE communication_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 conversation_id uuid NOT NULL REFERENCES conversations(id),
 kind text NOT NULL, subject_id uuid, private_account_id uuid REFERENCES accounts(id),
 created_at timestamptz NOT NULL DEFAULT now(), created_txid bigint NOT NULL DEFAULT txid_current()
);
CREATE INDEX communication_events_thread_id ON communication_events(conversation_id,id);
CREATE FUNCTION communication_change_event() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE thread uuid; subject uuid; kind text; private_user uuid;
BEGIN
 IF TG_TABLE_NAME='chat_messages' THEN thread:=NEW.conversation_id;subject:=NEW.id;kind:='message';
 ELSIF TG_TABLE_NAME IN ('chat_message_edits','chat_message_deletions') THEN
  subject:=NEW.message_id; SELECT conversation_id INTO thread FROM chat_messages WHERE id=subject;
  kind:=CASE TG_TABLE_NAME WHEN 'chat_message_edits' THEN 'edit' ELSE 'delete' END;
 ELSIF TG_TABLE_NAME='conversation_members' THEN
  thread:=NEW.conversation_id;subject:=NEW.account_id;
  IF TG_OP='UPDATE' AND NEW.active IS NOT DISTINCT FROM OLD.active AND NEW.last_read_sequence IS NOT DISTINCT FROM OLD.last_read_sequence THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND NEW.active IS NOT DISTINCT FROM OLD.active THEN kind:='read'; ELSE kind:='membership'; END IF;
 ELSIF TG_TABLE_NAME='conversations' THEN
  IF TG_OP='UPDATE' AND NEW.name IS NOT DISTINCT FROM OLD.name THEN RETURN NEW; END IF;
  thread:=NEW.id;subject:=NEW.id;kind:='conversation';
 ELSE
  IF TG_OP='DELETE' THEN thread:=OLD.conversation_id;subject:=OLD.message_id; ELSE thread:=NEW.conversation_id;subject:=NEW.message_id; END IF;
  kind:=CASE TG_TABLE_NAME WHEN 'chat_message_reactions' THEN 'reaction' WHEN 'chat_message_pins' THEN 'pin' ELSE 'hidden' END;
  IF TG_TABLE_NAME='chat_message_hidden' THEN IF TG_OP='DELETE' THEN private_user:=OLD.account_id; ELSE private_user:=NEW.account_id; END IF; END IF;
 END IF;
 INSERT INTO communication_events(conversation_id,kind,subject_id,private_account_id) VALUES(thread,kind,subject,private_user);
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER realtime_message AFTER INSERT ON chat_messages FOR EACH ROW EXECUTE FUNCTION communication_change_event();
CREATE TRIGGER realtime_edit AFTER INSERT ON chat_message_edits FOR EACH ROW EXECUTE FUNCTION communication_change_event();
CREATE TRIGGER realtime_delete AFTER INSERT ON chat_message_deletions FOR EACH ROW EXECUTE FUNCTION communication_change_event();
CREATE TRIGGER realtime_hidden AFTER INSERT OR DELETE ON chat_message_hidden FOR EACH ROW EXECUTE FUNCTION communication_change_event();
CREATE TRIGGER realtime_reaction AFTER INSERT OR DELETE ON chat_message_reactions FOR EACH ROW EXECUTE FUNCTION communication_change_event();
CREATE TRIGGER realtime_pin AFTER INSERT OR DELETE ON chat_message_pins FOR EACH ROW EXECUTE FUNCTION communication_change_event();
CREATE TRIGGER realtime_member AFTER INSERT OR UPDATE ON conversation_members FOR EACH ROW EXECUTE FUNCTION communication_change_event();
CREATE TRIGGER realtime_conversation AFTER UPDATE OF name ON conversations FOR EACH ROW EXECUTE FUNCTION communication_change_event();
