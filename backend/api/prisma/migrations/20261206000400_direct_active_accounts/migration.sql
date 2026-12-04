SET search_path=labassist_student,public;CREATE OR REPLACE FUNCTION conversation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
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
  IF NEW.kind='SELF' AND NOT communication_actor(NEW.created_by) THEN RAISE EXCEPTION 'Registered communication account required'; END IF;
  IF NEW.kind='DIRECT' AND NOT EXISTS (SELECT 1 FROM accounts a JOIN accounts b ON b.id=NEW.peer_high WHERE a.id=NEW.peer_low AND a.status='ACTIVE' AND b.status='ACTIVE') THEN RAISE EXCEPTION 'Registered recipient required'; END IF;
  IF NEW.kind='PROJECT' AND NOT EXISTS(SELECT 1 FROM projects WHERE id=NEW.project_id AND formed_by=NEW.created_by) THEN RAISE EXCEPTION 'Project conversation identity invalid'; END IF;
 END IF;
 IF NEW.photo_file_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM files f WHERE f.id=NEW.photo_file_id AND f.status='READY'
  AND f.mime_type LIKE 'image/%' AND conversation_access(f.uploaded_by,NEW.id)) THEN RAISE EXCEPTION 'Group photo must be a ready participant image'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION conversation_writable(actor UUID,conversation UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM conversations c WHERE c.id=conversation AND c.kind IN ('GROUP','DIRECT'))
  THEN communication_active_member(actor,conversation) AND conversation_access(actor,conversation)
  ELSE (communication_actor(actor) OR equipment_conversation_actor(actor,conversation)) AND conversation_access(actor,conversation) AND NOT EXISTS(
   SELECT 1 FROM conversations c JOIN projects p ON p.id=c.project_id WHERE c.id=conversation AND p.status IN ('COMPLETED','ARCHIVED')) END
$$;
