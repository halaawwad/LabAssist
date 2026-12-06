SET search_path=labassist_student,public;
-- Legacy rows remain unchanged and are not treated as fixed kits.
ALTER TABLE workshop_handovers ADD COLUMN fixed_kit BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE workshop_handovers ADD COLUMN issued_at TIMESTAMPTZ;
ALTER TABLE workshop_handovers ADD CONSTRAINT fixed_kit_issue_time CHECK (NOT fixed_kit OR issued_at IS NOT NULL);
CREATE UNIQUE INDEX one_fixed_kit_per_project ON workshop_handovers(project_id) WHERE fixed_kit;
ALTER TABLE workshop_handover_items ADD COLUMN returned_at TIMESTAMPTZ;
ALTER TABLE workshop_handover_items ADD COLUMN returned_by UUID REFERENCES accounts(id);
ALTER TABLE workshop_handover_items ADD CONSTRAINT equipment_return_actor_time CHECK ((returned_at IS NULL) = (returned_by IS NULL));
CREATE OR REPLACE FUNCTION workshop_record_access(actor UUID,record UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM workshop_records r JOIN accounts a ON a.id=actor WHERE r.id=record AND
  (a.status='ACTIVE' OR (a.status='PENDING_ACTIVATION' AND a.role='STUDENT' AND r.kind='NOTICE' AND r.category IN ('attendance','table','announcement','equipment'))) AND
  (data_manager(actor) OR EXISTS(SELECT 1 FROM workshop_record_recipients i WHERE i.record_id=r.id AND i.account_id=actor)
   AND ((r.kind='NOTICE' AND r.category='announcement' AND a.role IN ('STUDENT','SUPERVISOR')) OR
        (r.kind='NOTICE' AND r.category='attendance' AND a.role IN ('STUDENT','DEPARTMENT_HEAD')) OR
        (r.kind='NOTICE' AND r.category='equipment' AND a.role='STUDENT') OR
        (r.kind='NOTICE' AND r.category='table' AND a.role='STUDENT' AND team_member(actor,r.project_id)) OR
        (r.category<>'equipment' AND communication_actor(actor) AND (r.project_id IS NULL OR team_member(actor,r.project_id) OR project_supervisor(actor,r.project_id))))))
$$;
