SET search_path=labassist_student,public;

ALTER TABLE workshop_days DROP CONSTRAINT workshop_days_check;
ALTER TABLE workshop_days ADD CONSTRAINT workshop_days_hours_check CHECK (
  (is_working AND ((opens IS NULL AND closes IS NULL) OR (opens IS NOT NULL AND closes IS NOT NULL AND closes > opens)))
  OR (NOT is_working AND opens IS NULL AND closes IS NULL)
);

CREATE TABLE workshop_attendance_confirmations (
  term_id UUID NOT NULL REFERENCES academic_terms(id),
  day DATE NOT NULL,
  revision INT NOT NULL DEFAULT 0,
  confirmed BOOLEAN NOT NULL DEFAULT false,
  confirmed_by UUID REFERENCES accounts(id),
  confirmed_at TIMESTAMPTZ,
  PRIMARY KEY(term_id,day)
);
CREATE TABLE workshop_attendance_confirmation_requests (
  term_id UUID NOT NULL,
  day DATE NOT NULL,
  request_id UUID NOT NULL,
  expected_revision INT NOT NULL,
  result_revision INT NOT NULL,
  actor_id UUID NOT NULL REFERENCES accounts(id),
  PRIMARY KEY(term_id,day,request_id),
  FOREIGN KEY(term_id,day) REFERENCES workshop_attendance_confirmations(term_id,day)
);

-- Recipients are checked individually for attendance notices, including enrolled
-- students who have not yet been assigned to a project.
CREATE OR REPLACE FUNCTION workshop_record_access(actor UUID,record UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM workshop_records r JOIN accounts a ON a.id=actor WHERE r.id=record AND a.status='ACTIVE' AND
  (data_manager(actor) OR EXISTS(SELECT 1 FROM workshop_record_recipients i WHERE i.record_id=r.id AND i.account_id=actor)
   AND ((r.kind='NOTICE' AND r.category='attendance' AND a.role='STUDENT') OR
        communication_actor(actor) AND (r.project_id IS NULL OR team_member(actor,r.project_id) OR project_supervisor(actor,r.project_id)))))
$$;

CREATE FUNCTION attendance_day_lock(actor UUID, term UUID, on_day DATE) RETURNS VOID LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE today DATE=(clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date;
BEGIN
 IF NOT data_manager(actor) THEN RAISE EXCEPTION 'Workshop manager required'; END IF;
 IF EXTRACT(DOW FROM on_day) NOT BETWEEN 0 AND 4 THEN RAISE EXCEPTION 'Attendance is limited to working days'; END IF;
 IF on_day>today OR today>on_day+7 THEN RAISE EXCEPTION 'Attendance edit window closed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM academic_terms t WHERE t.id=term AND t.starts_on<=on_day AND (t.ends_on IS NULL OR t.ends_on>=on_day) AND t.starts_on<=today AND (t.ends_on IS NULL OR t.ends_on>=today)) THEN RAISE EXCEPTION 'Active term required'; END IF;
 INSERT INTO workshop_attendance_confirmations(term_id,day) VALUES(term,on_day) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM workshop_attendance_confirmations WHERE term_id=term AND day=on_day FOR UPDATE;
END $$;

CREATE FUNCTION save_daily_attendance(actor UUID, term UUID, on_day DATE, student UUID, expected INT, new_status TEXT) RETURNS INT LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE result INT;
BEGIN
 PERFORM attendance_day_lock(actor,term,on_day);
 IF NOT EXISTS(SELECT 1 FROM workshop_days WHERE term_id=term AND day=on_day) THEN
  PERFORM set_workshop_day(actor,term,on_day,true,NULL,NULL,'',-1);
 END IF;
 result=record_attendance(actor,term,on_day,student,expected,new_status);
 UPDATE workshop_attendance_confirmations SET revision=revision+1,confirmed=false,confirmed_by=NULL,confirmed_at=NULL WHERE term_id=term AND day=on_day;
 RETURN result;
END $$;

CREATE FUNCTION confirm_daily_attendance(actor UUID, term UUID, on_day DATE, expected INT, request UUID) RETURNS INT LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE current_revision INT; prior workshop_attendance_confirmation_requests%ROWTYPE; entry RECORD; record_id UUID;
BEGIN
 PERFORM attendance_day_lock(actor,term,on_day);
 SELECT * INTO prior FROM workshop_attendance_confirmation_requests WHERE term_id=term AND day=on_day AND request_id=request;
 IF FOUND THEN
  IF prior.expected_revision<>expected OR prior.actor_id<>actor THEN RAISE EXCEPTION 'Confirmation request key reused'; END IF;
  RETURN prior.result_revision;
 END IF;
 SELECT revision INTO current_revision FROM workshop_attendance_confirmations WHERE term_id=term AND day=on_day;
 PERFORM data_revision(current_revision,expected);
 IF NOT EXISTS(SELECT 1 FROM student_enrollments WHERE term_id=term) OR EXISTS(
  SELECT 1 FROM student_enrollments e LEFT JOIN workshop_attendance a ON a.term_id=e.term_id AND a.student_id=e.student_id AND a.day=on_day
  WHERE e.term_id=term AND a.student_id IS NULL
 ) THEN RAISE EXCEPTION 'Attendance decisions are required for every student'; END IF;
 UPDATE workshop_attendance_confirmations SET revision=revision+1,confirmed=true,confirmed_by=actor,confirmed_at=clock_timestamp() WHERE term_id=term AND day=on_day RETURNING revision INTO current_revision;
 FOR entry IN SELECT a.student_id FROM workshop_attendance a WHERE a.term_id=term AND a.day=on_day AND a.status='ABSENT' LOOP
  INSERT INTO workshop_records(seed_key,term_id,kind,category,body,created_by,updated_by)
   VALUES('attendance:'||term||':'||on_day||':'||entry.student_id,term,'NOTICE','attendance','Absent on '||on_day,actor,actor)
   ON CONFLICT(seed_key) DO NOTHING RETURNING id INTO record_id;
  IF record_id IS NOT NULL THEN INSERT INTO workshop_record_recipients(record_id,account_id) VALUES(record_id,entry.student_id); END IF;
  record_id=NULL;
 END LOOP;
 INSERT INTO workshop_attendance_confirmation_requests VALUES(term,on_day,request,expected,current_revision,actor);
 RETURN current_revision;
END $$;
