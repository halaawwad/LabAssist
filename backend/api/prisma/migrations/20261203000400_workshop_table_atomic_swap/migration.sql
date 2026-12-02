SET search_path=labassist_student,public;

-- Validate the final transaction state, allowing two full tables to exchange groups.
CREATE OR REPLACE FUNCTION assignment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(25102702);
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Assignment history cannot be deleted'; END IF;
 IF NOT data_manager(NEW.assigned_by) THEN RAISE EXCEPTION 'Workshop manager required'; END IF;
 IF TG_OP='UPDATE' AND ROW(NEW.project_id,NEW.term_id) IS DISTINCT FROM ROW(OLD.project_id,OLD.term_id)
 THEN RAISE EXCEPTION 'Assignment identity immutable'; END IF;
 IF NEW.released_at IS NULL THEN
  PERFORM 1 FROM workshop_tables WHERE id=NEW.table_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active table required'; END IF;
 END IF;
 IF TG_OP='UPDATE' THEN NEW.revision=OLD.revision+1; END IF;
 IF NEW.verified_by IS NOT NULL AND NOT data_manager(NEW.verified_by) THEN RAISE EXCEPTION 'Manager verification required'; END IF;
 NEW.updated_at=clock_timestamp(); RETURN NEW;
END $$;

CREATE FUNCTION check_workshop_table_capacity() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM workshop_tables t WHERE t.id=NEW.table_id AND
   (SELECT count(*) FROM workshop_table_assignments a WHERE a.table_id=t.id AND a.released_at IS NULL)>t.team_capacity)
 THEN RAISE EXCEPTION 'Table capacity exceeded'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER workshop_assignment_capacity
 AFTER INSERT OR UPDATE ON workshop_table_assignments DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION check_workshop_table_capacity();

CREATE FUNCTION swap_workshop_tables(actor UUID,first_project UUID,second_project UUID,first_expected INT,second_expected INT)
RETURNS VOID LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE first_row workshop_table_assignments%ROWTYPE; second_row workshop_table_assignments%ROWTYPE;
BEGIN
 IF NOT data_manager(actor) THEN RAISE EXCEPTION 'Workshop manager required'; END IF;
 IF first_project=second_project THEN RAISE EXCEPTION 'Distinct projects required'; END IF;
 PERFORM pg_advisory_xact_lock(25102702);
 SELECT * INTO first_row FROM workshop_table_assignments WHERE project_id=first_project AND released_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active assignment required'; END IF;
 SELECT * INTO second_row FROM workshop_table_assignments WHERE project_id=second_project AND released_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active assignment required'; END IF;
 PERFORM data_revision(first_row.revision,first_expected);
 PERFORM data_revision(second_row.revision,second_expected);
 IF first_row.table_id=second_row.table_id THEN RETURN; END IF;
 UPDATE workshop_table_assignments SET
  table_id=CASE WHEN project_id=first_project THEN second_row.table_id ELSE first_row.table_id END,
  assigned_by=actor,verified_by=NULL,verified_at=NULL
 WHERE project_id IN (first_project,second_project);
END $$;
