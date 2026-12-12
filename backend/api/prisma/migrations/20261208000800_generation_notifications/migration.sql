SET search_path=labassist_student,pg_temp;
ALTER TABLE notification_events ADD COLUMN component_generation_job_id uuid REFERENCES component_generation_jobs(id);
ALTER TABLE notification_events DROP CONSTRAINT notification_kind_source, DROP CONSTRAINT notification_source_count;
ALTER TABLE notification_events
 ADD CONSTRAINT notification_kind_source CHECK(kind IN ('MESSAGE','MEETING_INVITE','MEETING_UPDATED','MEETING_RESPONSE','REPORT_SUBMITTED','REPORT_REVIEWED','REPORT_REOPENED','WORKSHOP_UPDATE','MEETING_REQUEST','MEETING_REQUEST_RESPONSE','MEETING_CONFIRMED','MEETING_RESCHEDULED','MEETING_CANCELLED','MEETING_REMINDER','COMPONENT_GENERATION')),
 ADD CONSTRAINT notification_source_count CHECK(num_nonnulls(message_id,meeting_id,submission_id,feedback_id,document_id,workshop_record_id,meeting_request_id,component_generation_job_id)=1),
 ADD CONSTRAINT notification_source_generation CHECK((kind='COMPONENT_GENERATION')=(component_generation_job_id IS NOT NULL));
CREATE OR REPLACE FUNCTION notification_recipient_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE event notification_events%ROWTYPE;allowed BOOLEAN;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Notification history cannot be deleted; dismiss it'; END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.event_id,NEW.recipient_id) IS DISTINCT FROM ROW(OLD.event_id,OLD.recipient_id) OR OLD.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at OR OLD.dismissed_at IS NOT NULL AND NEW.dismissed_at IS DISTINCT FROM OLD.dismissed_at THEN RAISE EXCEPTION 'Notification identity and first-read state are immutable'; END IF; RETURN NEW;
 END IF;
 SELECT * INTO event FROM notification_events WHERE id=NEW.event_id;
 IF NEW.recipient_id=event.actor_id AND event.kind NOT IN ('MEETING_REMINDER','MEETING_CONFIRMED','COMPONENT_GENERATION') THEN RAISE EXCEPTION 'No self notification'; END IF;
 CASE event.kind
 WHEN 'MESSAGE' THEN SELECT conversation_access(NEW.recipient_id,m.conversation_id) INTO allowed FROM chat_messages m WHERE id=event.message_id;
 WHEN 'MEETING_INVITE' THEN allowed=(event.data->>'target' IS NULL OR (event.data->>'target')=NEW.recipient_id::text) AND meeting_access(NEW.recipient_id,event.meeting_id);
 WHEN 'MEETING_RESPONSE' THEN SELECT organizer_id=NEW.recipient_id INTO allowed FROM meetings WHERE id=event.meeting_id;
 WHEN 'MEETING_UPDATED','MEETING_CONFIRMED','MEETING_RESCHEDULED','MEETING_CANCELLED','MEETING_REMINDER' THEN allowed=meeting_access(NEW.recipient_id,event.meeting_id);
 WHEN 'MEETING_REQUEST','MEETING_REQUEST_RESPONSE' THEN allowed=meeting_request_access(NEW.recipient_id,event.meeting_request_id);
 WHEN 'REPORT_SUBMITTED' THEN SELECT project_supervisor(NEW.recipient_id,d.project_id) INTO allowed FROM report_submissions s JOIN report_documents d ON d.id=s.document_id WHERE s.id=event.submission_id;
 WHEN 'REPORT_REVIEWED' THEN SELECT team_member(NEW.recipient_id,d.project_id) INTO allowed FROM report_feedback f JOIN report_submissions s ON s.id=f.submission_id JOIN report_documents d ON d.id=s.document_id WHERE f.id=event.feedback_id;
 WHEN 'REPORT_REOPENED' THEN SELECT team_member(NEW.recipient_id,project_id) INTO allowed FROM report_documents WHERE id=event.document_id;
 WHEN 'WORKSHOP_UPDATE' THEN allowed=workshop_record_access(NEW.recipient_id,event.workshop_record_id);
 WHEN 'COMPONENT_GENERATION' THEN SELECT EXISTS(SELECT 1 FROM component_generation_job_requesters r WHERE r.job_id=event.component_generation_job_id AND r.account_id=NEW.recipient_id) INTO allowed;
 END CASE;
 IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Notification recipient scope invalid'; END IF; RETURN NEW;
END $$;
