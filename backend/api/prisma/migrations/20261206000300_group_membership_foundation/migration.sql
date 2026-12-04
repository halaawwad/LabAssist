-- GROUP membership is established by the trusted backend; existing conversation
-- types retain their original project/direct scope checks.
SET search_path=labassist_student,public;
CREATE OR REPLACE FUNCTION communication_member_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF NEW.active AND NOT (CASE WHEN EXISTS(SELECT 1 FROM conversations c WHERE c.id=NEW.conversation_id AND c.kind='GROUP')
   THEN EXISTS(SELECT 1 FROM accounts a WHERE a.id=NEW.account_id AND a.status='ACTIVE')
   ELSE conversation_access(NEW.account_id,NEW.conversation_id) END)
 THEN RAISE EXCEPTION 'Conversation member scope invalid'; END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.conversation_id,NEW.account_id,NEW.joined_at) IS DISTINCT FROM ROW(OLD.conversation_id,OLD.account_id,OLD.joined_at) THEN RAISE EXCEPTION 'Conversation member identity is immutable'; END IF;
  IF NEW.last_read_sequence<OLD.last_read_sequence THEN RAISE EXCEPTION 'Read cursor cannot move backwards'; END IF;
 END IF;
 IF NEW.last_read_sequence<>0 AND NOT EXISTS(SELECT 1 FROM chat_messages WHERE conversation_id=NEW.conversation_id AND sequence=NEW.last_read_sequence) THEN RAISE EXCEPTION 'Read cursor must target this conversation'; END IF;
 RETURN NEW;
END $$;
