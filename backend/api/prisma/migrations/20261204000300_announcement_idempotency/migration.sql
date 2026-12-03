SET search_path=labassist_student,public;
ALTER TABLE workshop_records ADD COLUMN announcement_payload_hash CHAR(64);
