-- Additive change: leave previously applied migrations and their checksums intact.
-- Sort before individual supervision so its historical assignment backfill can run.
CREATE OR REPLACE FUNCTION labassist_student.membership_window_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE term UUID; start_date DATE; end_date DATE; tz TEXT;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.project_id,NEW.term_id,NEW.student_id) IS DISTINCT FROM
     ROW(OLD.project_id,OLD.term_id,OLD.student_id) THEN
   RAISE EXCEPTION 'Close old membership then insert a new one';
  END IF;
  -- Assignment-only updates do not change membership. JSON works both before
  -- and after the supervisor_id column is introduced by the next migration.
  IF (to_jsonb(NEW) - 'supervisor_id') IS NOT DISTINCT FROM
     (to_jsonb(OLD) - 'supervisor_id') THEN RETURN NEW; END IF;
 END IF;
 term=CASE WHEN TG_OP='DELETE' THEN OLD.term_id ELSE NEW.term_id END;
 SELECT starts_on,ends_on,timezone INTO start_date,end_date,tz
 FROM academic_terms WHERE id=term;
 IF (now() AT TIME ZONE tz)::date<start_date OR
    (end_date IS NOT NULL AND (now() AT TIME ZONE tz)::date>end_date) THEN
  RAISE EXCEPTION 'Team changes allowed only during the active term';
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
