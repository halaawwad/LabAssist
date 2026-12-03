SET search_path=labassist_student,public;

-- Attendance recipients are explicitly listed; department heads may receive
-- escalation records without acquiring project-wide attendance access.
CREATE OR REPLACE FUNCTION workshop_record_access(actor UUID,record UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM workshop_records r JOIN accounts a ON a.id=actor WHERE r.id=record AND a.status='ACTIVE' AND
  (data_manager(actor) OR EXISTS(SELECT 1 FROM workshop_record_recipients i WHERE i.record_id=r.id AND i.account_id=actor)
   AND ((r.kind='NOTICE' AND r.category='attendance' AND a.role IN ('STUDENT','DEPARTMENT_HEAD')) OR
        communication_actor(actor) AND (r.project_id IS NULL OR team_member(actor,r.project_id) OR project_supervisor(actor,r.project_id)))))
$$;

CREATE FUNCTION escalate_confirmed_group_absence() RETURNS trigger
LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE grp RECORD; target DATE; cursor_day DATE; first_day DATE; streak INT; rec UUID; head RECORD;
BEGIN
 IF NOT NEW.confirmed THEN RETURN NEW; END IF;
 FOR grp IN
   SELECT p.id,p.name,p.project_number, array_agg(m.student_id ORDER BY m.student_id) AS students,
     string_agg(DISTINCT s.full_name, ', ' ORDER BY s.full_name) AS supervisors,
     greatest(t.starts_on, max((m.joined_at AT TIME ZONE 'Asia/Hebron')::date)) AS starts_on
   FROM projects p JOIN academic_terms t ON t.id=p.term_id
   JOIN project_students m ON m.project_id=p.id AND m.left_at IS NULL
   LEFT JOIN accounts s ON s.id=m.supervisor_id
   WHERE p.term_id=NEW.term_id AND p.status<>'ARCHIVED'
   GROUP BY p.id,p.name,p.project_number,t.starts_on
   HAVING count(*)>0 AND bool_and(m.supervisor_id IS NOT NULL)
 LOOP
   -- Revisit later confirmed days too: a correction can create a streak.
   FOR target IN SELECT c.day FROM workshop_attendance_confirmations c
     WHERE c.term_id=NEW.term_id AND c.confirmed AND c.day>=NEW.day ORDER BY c.day
   LOOP
     streak=0; first_day=NULL; cursor_day=target;
     WHILE cursor_day>=grp.starts_on LOOP
       IF extract(dow FROM cursor_day) BETWEEN 0 AND 4 THEN
         EXIT WHEN NOT EXISTS(SELECT 1 FROM workshop_attendance_confirmations c WHERE c.term_id=NEW.term_id AND c.day=cursor_day AND c.confirmed)
           OR EXISTS(SELECT 1 FROM unnest(grp.students) student WHERE NOT EXISTS
             (SELECT 1 FROM workshop_attendance a WHERE a.term_id=NEW.term_id AND a.day=cursor_day AND a.student_id=student AND a.status='ABSENT'));
         streak=streak+1; first_day=cursor_day;
       END IF;
       cursor_day=cursor_day-1;
     END LOOP;
     IF streak>=15 AND (streak-15)%5=0 AND EXISTS(SELECT 1 FROM accounts WHERE role='DEPARTMENT_HEAD' AND status='ACTIVE') THEN
       rec=NULL;
       INSERT INTO workshop_records(seed_key,term_id,kind,category,body,created_by,updated_by)
         VALUES('attendance-escalation:'||NEW.term_id||':'||grp.id||':'||target,NEW.term_id,'NOTICE','attendance',
           'Group: '||COALESCE(NULLIF(grp.name,''),grp.id::text)||'; Project: '||COALESCE(grp.project_number,grp.id::text)||
           '; Full-group absence: '||first_day||' to '||target||'; Responsible supervisors: '||grp.supervisors,
           NEW.confirmed_by,NEW.confirmed_by)
         ON CONFLICT(seed_key) DO NOTHING RETURNING id INTO rec;
       IF rec IS NOT NULL THEN
         FOR head IN SELECT id FROM accounts WHERE role='DEPARTMENT_HEAD' AND status='ACTIVE' LOOP
           INSERT INTO workshop_record_recipients(record_id,account_id) VALUES(rec,head.id);
         END LOOP;
       END IF;
     END IF;
   END LOOP;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER group_absence_escalation AFTER UPDATE OF confirmed ON workshop_attendance_confirmations
FOR EACH ROW EXECUTE FUNCTION escalate_confirmed_group_absence();
