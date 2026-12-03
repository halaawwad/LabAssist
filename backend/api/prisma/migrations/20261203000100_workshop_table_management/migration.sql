SET search_path=labassist_student,public;

-- Keep assignment and table identities so existing history remains valid.
ALTER TABLE workshop_table_assignments ADD COLUMN released_at TIMESTAMPTZ;
ALTER TABLE workshop_tables ADD COLUMN deleted_at TIMESTAMPTZ;
ALTER TABLE workshop_table_history ADD COLUMN action TEXT NOT NULL DEFAULT 'ASSIGNED'
  CHECK (action IN ('ASSIGNED','REASSIGNED','RELEASED','VERIFIED'));

CREATE FUNCTION guard_workshop_table_change() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(25102702);
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Tables with history must be retained'; END IF;
 IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL AND EXISTS
   (SELECT 1 FROM workshop_table_assignments WHERE table_id=OLD.id AND released_at IS NULL)
 THEN RAISE EXCEPTION 'Cannot remove a table with active assignments'; END IF;
 IF NEW.team_capacity < (SELECT count(*) FROM workshop_table_assignments WHERE table_id=OLD.id AND released_at IS NULL)
 THEN RAISE EXCEPTION 'Table capacity below active assignment count'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER workshop_table_change_guard BEFORE UPDATE OR DELETE ON workshop_tables
 FOR EACH ROW EXECUTE FUNCTION guard_workshop_table_change();

CREATE OR REPLACE FUNCTION assignment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE capacity INT;
BEGIN
 PERFORM pg_advisory_xact_lock(25102702);
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Assignment history cannot be deleted'; END IF;
 IF NOT data_manager(NEW.assigned_by) THEN RAISE EXCEPTION 'Workshop manager required'; END IF;
 IF TG_OP='UPDATE' AND ROW(NEW.project_id,NEW.term_id) IS DISTINCT FROM ROW(OLD.project_id,OLD.term_id)
 THEN RAISE EXCEPTION 'Assignment identity immutable'; END IF;
 IF NEW.released_at IS NULL THEN
  SELECT team_capacity INTO capacity FROM workshop_tables WHERE id=NEW.table_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active table required'; END IF;
  IF (SELECT count(*) FROM workshop_table_assignments WHERE table_id=NEW.table_id AND released_at IS NULL AND project_id<>NEW.project_id)>=capacity
  THEN RAISE EXCEPTION 'Table capacity exceeded'; END IF;
 END IF;
 IF TG_OP='UPDATE' THEN NEW.revision=OLD.revision+1; END IF;
 IF NEW.verified_by IS NOT NULL AND NOT data_manager(NEW.verified_by) THEN RAISE EXCEPTION 'Manager verification required'; END IF;
 NEW.updated_at=clock_timestamp(); RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION assignment_history_trigger() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE event TEXT;
BEGIN
 event=CASE WHEN TG_OP='INSERT' THEN 'ASSIGNED'
   WHEN NEW.released_at IS NOT NULL AND OLD.released_at IS NULL THEN 'RELEASED'
   WHEN NEW.released_at IS NULL AND (OLD.released_at IS NOT NULL OR NEW.table_id<>OLD.table_id) THEN 'REASSIGNED'
   ELSE 'VERIFIED' END;
 INSERT INTO workshop_table_history(project_id,table_id,actor_id,revision,action)
 VALUES(NEW.project_id,NEW.table_id,NEW.assigned_by,NEW.revision,event);
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION assign_workshop_table(actor UUID,project UUID,target TEXT,expected INT) RETURNS INT LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE value INT;term UUID;
BEGIN
 IF NOT data_manager(actor) THEN RAISE EXCEPTION 'Workshop manager required'; END IF;
 PERFORM pg_advisory_xact_lock(25102702);
 SELECT term_id INTO term FROM projects WHERE id=project AND status NOT IN ('COMPLETED','ARCHIVED') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Current project required'; END IF;
 SELECT revision INTO value FROM workshop_table_assignments WHERE project_id=project FOR UPDATE;
 PERFORM data_revision(COALESCE(value,-1),expected);
 INSERT INTO workshop_table_assignments(project_id,term_id,table_id,assigned_by) VALUES(project,term,target,actor)
 ON CONFLICT(project_id) DO UPDATE SET table_id=target,assigned_by=actor,released_at=NULL,verified_by=NULL,verified_at=NULL
 RETURNING revision INTO value; RETURN value;
END $$;

CREATE FUNCTION release_workshop_table(actor UUID,project UUID,expected INT) RETURNS INT LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE value INT;
BEGIN
 IF NOT data_manager(actor) THEN RAISE EXCEPTION 'Workshop manager required'; END IF;
 PERFORM pg_advisory_xact_lock(25102702);
 SELECT revision INTO value FROM workshop_table_assignments WHERE project_id=project AND released_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active assignment required'; END IF;
 PERFORM data_revision(value,expected);
 UPDATE workshop_table_assignments SET released_at=clock_timestamp(),assigned_by=actor,verified_at=NULL,verified_by=NULL
 WHERE project_id=project RETURNING revision INTO value;
 RETURN value;
END $$;
