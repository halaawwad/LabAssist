ALTER TABLE labassist_student.project_students
  ADD COLUMN supervisor_id UUID REFERENCES labassist_student.accounts(id);

-- Only a single project supervisor makes an existing assignment unambiguous.
UPDATE labassist_student.project_students m SET supervisor_id = s.supervisor_id
FROM (SELECT project_id, min(supervisor_id::text)::uuid AS supervisor_id
      FROM labassist_student.project_supervisors GROUP BY project_id HAVING count(*) = 1) s
WHERE m.project_id = s.project_id AND m.left_at IS NULL;

CREATE FUNCTION labassist_student.check_individual_project_supervisor() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.left_at IS NULL AND NEW.supervisor_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM labassist_student.project_supervisors
    WHERE project_id=NEW.project_id AND supervisor_id=NEW.supervisor_id
  ) THEN RAISE EXCEPTION 'Supervisor is not assigned to this project'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER individual_project_supervisor_check
BEFORE INSERT OR UPDATE ON labassist_student.project_students
FOR EACH ROW EXECUTE FUNCTION labassist_student.check_individual_project_supervisor();

CREATE FUNCTION labassist_student.guard_individual_project_supervisor() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM labassist_student.project_students
             WHERE project_id=OLD.project_id AND supervisor_id=OLD.supervisor_id AND left_at IS NULL)
  THEN RAISE EXCEPTION 'Supervisor has current individual assignments'; END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER individual_project_supervisor_guard
BEFORE DELETE OR UPDATE ON labassist_student.project_supervisors
FOR EACH ROW EXECUTE FUNCTION labassist_student.guard_individual_project_supervisor();
