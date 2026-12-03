SET search_path=labassist_student,public;

-- Track the last delivered state independently of edits that have not yet been
-- confirmed. Existing absence notices remain visible and keep their history.
CREATE TABLE workshop_attendance_notice_state (
 term_id UUID NOT NULL REFERENCES academic_terms(id),
 day DATE NOT NULL,
 student_id UUID NOT NULL REFERENCES accounts(id),
 status TEXT NOT NULL CHECK(status IN ('PRESENT','ABSENT')),
 PRIMARY KEY(term_id,day,student_id)
);
INSERT INTO workshop_attendance_notice_state(term_id,day,student_id,status)
 SELECT r.term_id,split_part(r.seed_key,':',3)::date,i.account_id,'ABSENT'
 FROM workshop_records r JOIN workshop_record_recipients i ON i.record_id=r.id
 WHERE r.category='attendance' AND r.seed_key ~ '^attendance:[0-9a-f-]+:[0-9]{4}-[0-9]{2}-[0-9]{2}:[0-9a-f-]+$'
 ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION confirm_daily_attendance(actor UUID, term UUID, on_day DATE, expected INT, request UUID) RETURNS INT LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE current_revision INT; prior workshop_attendance_confirmation_requests%ROWTYPE; entry RECORD; record_id UUID; previous_status TEXT; body_text TEXT;
BEGIN
 PERFORM attendance_day_lock(actor,term,on_day);
 SELECT * INTO prior FROM workshop_attendance_confirmation_requests WHERE term_id=term AND day=on_day AND request_id=request;
 IF FOUND THEN
  IF prior.expected_revision<>expected OR prior.actor_id<>actor THEN RAISE EXCEPTION 'Confirmation request key reused'; END IF;
  RETURN prior.result_revision;
 END IF;
 SELECT revision INTO current_revision FROM workshop_attendance_confirmations WHERE term_id=term AND day=on_day;
 PERFORM data_revision(current_revision,expected);
 IF EXISTS(SELECT 1 FROM student_enrollments e LEFT JOIN workshop_attendance a ON a.term_id=e.term_id AND a.student_id=e.student_id AND a.day=on_day WHERE e.term_id=term AND a.student_id IS NULL) THEN RAISE EXCEPTION 'Attendance decisions are required for every student'; END IF;
 UPDATE workshop_attendance_confirmations SET revision=revision+1,confirmed=true,confirmed_by=actor,confirmed_at=clock_timestamp() WHERE term_id=term AND day=on_day RETURNING revision INTO current_revision;
 FOR entry IN SELECT a.student_id,a.status FROM workshop_attendance a WHERE a.term_id=term AND a.day=on_day LOOP
  SELECT s.status INTO previous_status FROM workshop_attendance_notice_state s WHERE s.term_id=term AND s.day=on_day AND s.student_id=entry.student_id;
  IF entry.status='ABSENT' AND previous_status IS DISTINCT FROM 'ABSENT' THEN
   body_text='Absent on '||on_day;
  ELSIF entry.status='PRESENT' AND previous_status='ABSENT' THEN
   body_text='Attendance corrected to present on '||on_day;
  ELSE
   CONTINUE;
  END IF;
  INSERT INTO workshop_records(seed_key,term_id,kind,category,body,created_by,updated_by)
   VALUES('attendance-event:'||term||':'||on_day||':'||entry.student_id||':'||current_revision,term,'NOTICE','attendance',body_text,actor,actor)
   ON CONFLICT(seed_key) DO NOTHING RETURNING id INTO record_id;
  IF record_id IS NOT NULL THEN INSERT INTO workshop_record_recipients(record_id,account_id) VALUES(record_id,entry.student_id); END IF;
  INSERT INTO workshop_attendance_notice_state(term_id,day,student_id,status) VALUES(term,on_day,entry.student_id,entry.status)
   ON CONFLICT(term_id,day,student_id) DO UPDATE SET status=excluded.status;
  record_id=NULL; previous_status=NULL;
 END LOOP;
 INSERT INTO workshop_attendance_confirmation_requests VALUES(term,on_day,request,expected,current_revision,actor);
 RETURN current_revision;
END $$;
