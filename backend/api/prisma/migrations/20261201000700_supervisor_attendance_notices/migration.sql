SET search_path=labassist_student,public;

-- Last delivered absent set, used only to decide whether a correction is needed.
CREATE TABLE workshop_supervisor_attendance_notice_state (
  term_id UUID NOT NULL REFERENCES academic_terms(id), day DATE NOT NULL,
  supervisor_id UUID NOT NULL REFERENCES accounts(id), student_ids UUID[] NOT NULL,
  PRIMARY KEY(term_id, day, supervisor_id)
);

CREATE FUNCTION notify_supervisor_attendance() RETURNS trigger
LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE recipient RECORD; absent UUID[]; prior UUID[]; names TEXT; message TEXT; record_id UUID;
BEGIN
 IF NOT NEW.confirmed THEN RETURN NEW; END IF;
 FOR recipient IN
   SELECT id FROM accounts WHERE status='ACTIVE' AND role='SUPERVISOR' AND id IN (
     SELECT m.supervisor_id FROM project_students m
       JOIN workshop_attendance a ON a.term_id=m.term_id AND a.student_id=m.student_id AND a.day=NEW.day
       WHERE m.term_id=NEW.term_id AND m.left_at IS NULL AND a.status='ABSENT' AND m.supervisor_id IS NOT NULL
     UNION SELECT supervisor_id FROM workshop_supervisor_attendance_notice_state WHERE term_id=NEW.term_id AND day=NEW.day
   )
 LOOP
   SELECT COALESCE(array_agg(m.student_id ORDER BY m.student_id),ARRAY[]::uuid[]), string_agg(s.full_name, ', ' ORDER BY m.student_id)
     INTO absent,names FROM project_students m
     JOIN accounts s ON s.id=m.student_id
     JOIN workshop_attendance a ON a.term_id=m.term_id AND a.student_id=m.student_id AND a.day=NEW.day
     WHERE m.term_id=NEW.term_id AND m.left_at IS NULL AND m.supervisor_id=recipient.id AND a.status='ABSENT';
   SELECT student_ids INTO prior FROM workshop_supervisor_attendance_notice_state
     WHERE term_id=NEW.term_id AND day=NEW.day AND supervisor_id=recipient.id;
   IF prior IS NULL AND cardinality(absent)=0 OR prior=absent THEN CONTINUE; END IF;
   message=CASE WHEN prior IS NULL THEN 'Absent students on ' ELSE 'Attendance correction on ' END || NEW.day || ': ' || COALESCE(names,'No assigned students absent');
   INSERT INTO workshop_records(seed_key,term_id,kind,category,body,created_by,updated_by)
     VALUES('attendance-supervisor:'||NEW.term_id||':'||NEW.day||':'||recipient.id||':'||NEW.revision,
       NEW.term_id,'NOTICE','attendance',message,NEW.confirmed_by,NEW.confirmed_by)
     RETURNING id INTO record_id;
   INSERT INTO workshop_record_recipients(record_id,account_id) VALUES(record_id,recipient.id);
   INSERT INTO workshop_supervisor_attendance_notice_state(term_id,day,supervisor_id,student_ids)
     VALUES(NEW.term_id,NEW.day,recipient.id,absent)
     ON CONFLICT(term_id,day,supervisor_id) DO UPDATE SET student_ids=excluded.student_ids;
   prior=NULL;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER supervisor_attendance_confirmed AFTER UPDATE OF confirmed ON workshop_attendance_confirmations
FOR EACH ROW EXECUTE FUNCTION notify_supervisor_attendance();
