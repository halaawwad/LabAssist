SET search_path=labassist_student,public;

-- Existing records retain their original shape and notification history.
ALTER TABLE workshop_records ADD COLUMN title TEXT;
ALTER TABLE workshop_records ADD COLUMN priority TEXT;
ALTER TABLE workshop_records ADD CONSTRAINT workshop_announcement_metadata CHECK (
  (category='announcement' AND title IS NOT NULL AND priority IS NOT NULL AND length(btrim(title))>0
    AND priority IN ('URGENT','IMPORTANT','NORMAL')) OR
  (category<>'announcement' AND title IS NULL AND priority IS NULL)
);

CREATE FUNCTION preserve_workshop_announcement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.category='announcement' THEN
    RAISE EXCEPTION 'Sent announcements cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER workshop_announcement_immutable BEFORE UPDATE OR DELETE ON workshop_records
  FOR EACH ROW EXECUTE FUNCTION preserve_workshop_announcement();

-- A recipient keeps access to an announcement even after leaving a group.
CREATE OR REPLACE FUNCTION workshop_record_access(actor UUID,record UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM workshop_records r JOIN accounts a ON a.id=actor WHERE r.id=record AND
  (a.status='ACTIVE' OR (a.status='PENDING_ACTIVATION' AND a.role='STUDENT' AND r.kind='NOTICE' AND r.category IN ('attendance','table','announcement'))) AND
  (data_manager(actor) OR EXISTS(SELECT 1 FROM workshop_record_recipients i WHERE i.record_id=r.id AND i.account_id=actor)
   AND ((r.kind='NOTICE' AND r.category='announcement' AND a.role IN ('STUDENT','SUPERVISOR')) OR
        (r.kind='NOTICE' AND r.category='attendance' AND a.role IN ('STUDENT','DEPARTMENT_HEAD')) OR
        (r.kind='NOTICE' AND r.category='table' AND a.role='STUDENT' AND team_member(actor,r.project_id)) OR
        communication_actor(actor) AND (r.project_id IS NULL OR team_member(actor,r.project_id) OR project_supervisor(actor,r.project_id)))))
$$;
