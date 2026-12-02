SET search_path=labassist_student,public;

-- Enrolled students can have attendance before account activation. Queue only
-- their attendance notices; authentication still requires an active account.
CREATE OR REPLACE FUNCTION workshop_record_access(actor UUID,record UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM workshop_records r JOIN accounts a ON a.id=actor WHERE r.id=record AND
  (a.status='ACTIVE' OR (a.status='PENDING_ACTIVATION' AND a.role='STUDENT' AND r.kind='NOTICE' AND r.category='attendance')) AND
  (data_manager(actor) OR EXISTS(SELECT 1 FROM workshop_record_recipients i WHERE i.record_id=r.id AND i.account_id=actor)
   AND ((r.kind='NOTICE' AND r.category='attendance' AND a.role IN ('STUDENT','DEPARTMENT_HEAD')) OR
        communication_actor(actor) AND (r.project_id IS NULL OR team_member(actor,r.project_id) OR project_supervisor(actor,r.project_id)))))
$$;
