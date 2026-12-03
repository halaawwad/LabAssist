SET search_path=labassist_student,public;

-- A legacy closure record must not turn a Sunday–Thursday into an attendance
-- holiday. Preserve its reason and any existing configured working hours.
CREATE OR REPLACE FUNCTION save_daily_attendance(actor UUID, term UUID, on_day DATE, student UUID, expected INT, new_status TEXT) RETURNS INT LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE result INT; calendar_revision INT; calendar_working BOOLEAN; calendar_reason TEXT;
BEGIN
 PERFORM attendance_day_lock(actor,term,on_day);
 SELECT revision,is_working,reason INTO calendar_revision,calendar_working,calendar_reason FROM workshop_days WHERE term_id=term AND day=on_day FOR UPDATE;
 IF NOT FOUND THEN
  PERFORM set_workshop_day(actor,term,on_day,true,NULL,NULL,'',-1);
 ELSIF NOT calendar_working THEN
  PERFORM set_workshop_day(actor,term,on_day,true,NULL,NULL,calendar_reason,calendar_revision);
 END IF;
 result=record_attendance(actor,term,on_day,student,expected,new_status);
 UPDATE workshop_attendance_confirmations SET revision=revision+1,confirmed=false,confirmed_by=NULL,confirmed_at=NULL WHERE term_id=term AND day=on_day;
 RETURN result;
END $$;
