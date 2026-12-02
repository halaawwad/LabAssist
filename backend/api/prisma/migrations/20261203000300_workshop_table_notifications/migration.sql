SET search_path=labassist_student,public;

CREATE OR REPLACE FUNCTION workshop_record_access(actor UUID,record UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM workshop_records r JOIN accounts a ON a.id=actor WHERE r.id=record AND
  (a.status='ACTIVE' OR (a.status='PENDING_ACTIVATION' AND a.role='STUDENT' AND r.kind='NOTICE' AND r.category IN ('attendance','table'))) AND
  (data_manager(actor) OR EXISTS(SELECT 1 FROM workshop_record_recipients i WHERE i.record_id=r.id AND i.account_id=actor)
   AND ((r.kind='NOTICE' AND r.category='attendance' AND a.role IN ('STUDENT','DEPARTMENT_HEAD')) OR
        (r.kind='NOTICE' AND r.category='table' AND a.role='STUDENT' AND team_member(actor,r.project_id)) OR
        communication_actor(actor) AND (r.project_id IS NULL OR team_member(actor,r.project_id) OR project_supervisor(actor,r.project_id)))))
$$;

CREATE FUNCTION notify_workshop_table_change() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE record_id UUID; message TEXT;
BEGIN
 IF TG_OP='UPDATE' AND NEW.table_id=OLD.table_id AND NEW.released_at IS NOT DISTINCT FROM OLD.released_at THEN RETURN NEW; END IF;
 message=CASE WHEN NEW.released_at IS NULL THEN 'Workshop table assigned: '||NEW.table_id ELSE 'Workshop table released' END;
 INSERT INTO workshop_records(seed_key,term_id,project_id,kind,category,body,created_by,updated_by)
 VALUES('table-assignment:'||NEW.project_id||':'||NEW.revision,NEW.term_id,NEW.project_id,'NOTICE','table',message,NEW.assigned_by,NEW.assigned_by)
 RETURNING id INTO record_id;
 INSERT INTO workshop_record_recipients(record_id,account_id)
 SELECT record_id,m.student_id FROM project_students m JOIN accounts a ON a.id=m.student_id
 WHERE m.project_id=NEW.project_id AND m.left_at IS NULL AND a.status IN ('ACTIVE','PENDING_ACTIVATION');
 RETURN NEW;
END $$;
CREATE TRIGGER workshop_table_notification AFTER INSERT OR UPDATE ON workshop_table_assignments
 FOR EACH ROW EXECUTE FUNCTION notify_workshop_table_change();
