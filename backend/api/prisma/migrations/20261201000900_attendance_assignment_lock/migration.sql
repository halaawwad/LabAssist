SET search_path=labassist_student,public;

-- Group editing already holds this lock. Confirmation must see a stable set of
-- individual assignments while deciding recipients and escalations.
CREATE FUNCTION lock_attendance_assignments() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.confirmed THEN PERFORM pg_advisory_xact_lock(25102701); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER attendance_assignment_lock BEFORE UPDATE OF confirmed ON workshop_attendance_confirmations
FOR EACH ROW EXECUTE FUNCTION lock_attendance_assignments();
