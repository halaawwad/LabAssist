-- Add immutable supervisor checklist history to the existing check-run ledger.
-- Existing student checks and all previous migrations remain unchanged.
CREATE OR REPLACE FUNCTION report_check_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE project UUID;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Report check history cannot be deleted'; END IF;
 SELECT d.project_id INTO project FROM report_documents d JOIN report_versions v ON v.document_id=d.id WHERE v.id=NEW.version_id;
 IF NOT team_member(NEW.requested_by,project) AND NOT (
  NEW.kind='ABET' AND NEW.engine='labassist-supervisor-checklist-v1'
  AND project_supervisor(NEW.requested_by,project)
  AND EXISTS(SELECT 1 FROM projects p JOIN academic_terms t ON t.id=p.term_id
    WHERE p.id=project AND p.status NOT IN ('COMPLETED','ARCHIVED')
    AND t.starts_on<=(now() AT TIME ZONE 'Asia/Hebron')::date
    AND (t.ends_on IS NULL OR t.ends_on>=(now() AT TIME ZONE 'Asia/Hebron')::date))
  AND EXISTS(SELECT 1 FROM report_submissions WHERE version_id=NEW.version_id AND state='SUBMITTED')
 ) THEN RAISE EXCEPTION 'Report check requester must be a teammate or current version reviewer'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status<>'PENDING' OR NEW.status='PENDING' OR ROW(NEW.id,NEW.version_id,NEW.requested_by,NEW.kind,NEW.engine,NEW.model,NEW.created_at) IS DISTINCT FROM
   ROW(OLD.id,OLD.version_id,OLD.requested_by,OLD.kind,OLD.engine,OLD.model,OLD.created_at) THEN RAISE EXCEPTION 'Report check result is immutable'; END IF;
  NEW.finished_at=clock_timestamp();
 ELSE
  IF NEW.status<>'PENDING' THEN RAISE EXCEPTION 'Report check starts pending'; END IF;
  NEW.created_at=clock_timestamp();
 END IF;
 RETURN NEW;
END $$;
