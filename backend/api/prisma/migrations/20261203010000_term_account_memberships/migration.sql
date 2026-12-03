CREATE TABLE labassist_student.term_account_memberships (
 term_id uuid NOT NULL REFERENCES labassist_student.academic_terms(id),
 account_id uuid NOT NULL REFERENCES labassist_student.accounts(id),
 registered_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz,
 created_by uuid REFERENCES labassist_student.accounts(id),
 PRIMARY KEY(term_id,account_id),
 CHECK(left_at IS NULL OR left_at>=registered_at)
);
CREATE INDEX term_account_membership_account ON labassist_student.term_account_memberships(account_id,term_id);
INSERT INTO labassist_student.term_account_memberships(term_id,account_id)
 SELECT term_id,student_id FROM labassist_student.student_enrollments
 UNION SELECT p.term_id,ps.supervisor_id FROM labassist_student.project_supervisors ps JOIN labassist_student.projects p ON p.id=ps.project_id
 ON CONFLICT DO NOTHING;
INSERT INTO labassist_student.term_account_memberships(term_id,account_id)
 SELECT t.id,a.id FROM labassist_student.academic_terms t CROSS JOIN labassist_student.accounts a
 WHERE a.role='WORKSHOP_MANAGER' AND a.status='ACTIVE' AND t.starts_on<=(now() AT TIME ZONE t.timezone)::date AND (t.ends_on IS NULL OR t.ends_on>=(now() AT TIME ZONE t.timezone)::date)
 ON CONFLICT DO NOTHING;
CREATE FUNCTION labassist_student.register_project_term_account() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='student_enrollments' THEN
  INSERT INTO term_account_memberships(term_id,account_id) VALUES(NEW.term_id,NEW.student_id) ON CONFLICT DO NOTHING;
 ELSE
  INSERT INTO term_account_memberships(term_id,account_id) SELECT term_id,NEW.supervisor_id FROM projects WHERE id=NEW.project_id ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER student_enrollment_term_roster AFTER INSERT ON labassist_student.student_enrollments FOR EACH ROW EXECUTE FUNCTION labassist_student.register_project_term_account();
CREATE TRIGGER project_supervisor_term_roster AFTER INSERT ON labassist_student.project_supervisors FOR EACH ROW EXECUTE FUNCTION labassist_student.register_project_term_account();
