SET search_path=labassist_student,public;
-- Historical students remain scoped to direct conversations with their workshop manager.
CREATE FUNCTION equipment_reminder_pair(first_id UUID, second_id UUID, require_outstanding BOOLEAN) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS (SELECT 1 FROM accounts student JOIN accounts manager ON manager.id IN (first_id,second_id) AND manager.role='WORKSHOP_MANAGER' AND manager.status='ACTIVE'
 JOIN project_students member ON member.student_id=student.id JOIN workshop_handovers handover ON handover.project_id=member.project_id AND handover.fixed_kit
 WHERE student.id IN (first_id,second_id) AND student.id<>manager.id AND student.role='STUDENT' AND student.status='ACTIVE'
 AND (NOT require_outstanding OR EXISTS (SELECT 1 FROM workshop_handover_items item WHERE item.handover_id=handover.id AND item.returned_at IS NULL)))
$$;
CREATE FUNCTION equipment_conversation_actor(actor UUID, conversation UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS (SELECT 1 FROM conversations c WHERE c.id=conversation AND c.kind='DIRECT' AND actor IN (c.peer_low,c.peer_high) AND equipment_reminder_pair(c.peer_low,c.peer_high,false))
$$;
CREATE OR REPLACE FUNCTION conversation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Conversation history cannot be deleted'; END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.id,NEW.kind,NEW.project_id,NEW.owner_id,NEW.peer_low,NEW.peer_high,NEW.created_by,NEW.created_at) IS DISTINCT FROM
    ROW(OLD.id,OLD.kind,OLD.project_id,OLD.owner_id,OLD.peer_low,OLD.peer_high,OLD.created_by,OLD.created_at)
  THEN RAISE EXCEPTION 'Conversation identity is immutable'; END IF;
  NEW.revision=OLD.revision+1;NEW.updated_at=clock_timestamp();
 ELSE
  IF NEW.kind='SELF' AND NEW.created_by<>NEW.owner_id OR NEW.kind='DIRECT' AND NEW.created_by NOT IN (NEW.peer_low,NEW.peer_high)
  THEN RAISE EXCEPTION 'Conversation creator must be a participant'; END IF;
  IF NEW.kind<>'PROJECT' AND NOT communication_actor(NEW.created_by) THEN RAISE EXCEPTION 'Registered communication account required'; END IF;
  IF NEW.kind='DIRECT' AND (NOT communication_actor(NEW.peer_low) OR NOT communication_actor(NEW.peer_high)) AND NOT equipment_reminder_pair(NEW.peer_low,NEW.peer_high,true) THEN RAISE EXCEPTION 'Registered recipient required'; END IF;
  IF NEW.kind='PROJECT' AND NOT EXISTS(SELECT 1 FROM projects WHERE id=NEW.project_id AND formed_by=NEW.created_by) THEN RAISE EXCEPTION 'Project conversation identity invalid'; END IF;
 END IF;
 IF NEW.photo_file_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM files f WHERE f.id=NEW.photo_file_id AND f.status='READY'
  AND f.mime_type LIKE 'image/%' AND conversation_access(f.uploaded_by,NEW.id)) THEN RAISE EXCEPTION 'Group photo must be a ready participant image'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION conversation_writable(actor UUID,conversation UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT (communication_actor(actor) OR equipment_conversation_actor(actor,conversation)) AND conversation_access(actor,conversation) AND NOT EXISTS(
  SELECT 1 FROM conversations c JOIN projects p ON p.id=c.project_id WHERE c.id=conversation AND p.status IN ('COMPLETED','ARCHIVED'))
$$;
