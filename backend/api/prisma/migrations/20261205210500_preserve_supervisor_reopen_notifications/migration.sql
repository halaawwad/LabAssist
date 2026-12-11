-- Student revision drafts are not supervisor reopen events; submitted/review notifications are unchanged.
CREATE OR REPLACE FUNCTION communication_event_trigger() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='chat_messages' THEN PERFORM emit_communication_event('message:'||NEW.id,'MESSAGE',NEW.sender_id,NEW.id);
 ELSIF TG_TABLE_NAME='meeting_participants' THEN
  IF TG_OP='INSERT' AND NEW.account_id<>NEW.invited_by THEN PERFORM emit_communication_event('meeting-invite:'||NEW.meeting_id||':'||NEW.account_id,'MEETING_INVITE',NEW.invited_by,NEW.meeting_id,NEW.account_id);
  ELSIF TG_OP='UPDATE' AND NEW.response<>'PENDING' AND NEW.response IS DISTINCT FROM OLD.response THEN PERFORM emit_communication_event('meeting-response:'||NEW.meeting_id||':'||NEW.account_id||':'||NEW.revision,'MEETING_RESPONSE',NEW.account_id,NEW.meeting_id);END IF;
 ELSIF TG_TABLE_NAME='meetings' THEN PERFORM emit_communication_event('meeting-update:'||NEW.id||':'||NEW.revision,'MEETING_UPDATED',NEW.organizer_id,NEW.id);
 ELSIF TG_TABLE_NAME='report_submissions' THEN PERFORM emit_communication_event('report-submitted:'||NEW.id,'REPORT_SUBMITTED',NEW.submitted_by,NEW.id);
 ELSIF TG_TABLE_NAME='report_feedback' THEN PERFORM emit_communication_event('report-feedback:'||NEW.id,'REPORT_REVIEWED',NEW.created_by,NEW.id);
 ELSIF TG_TABLE_NAME='report_documents' AND OLD.state='SUBMITTED' AND NEW.state='DRAFT' AND NEW.kind<>'WEEKLY' AND project_supervisor(NEW.updated_by,NEW.project_id) THEN
  PERFORM emit_communication_event('report-reopen:'||NEW.id||':'||NEW.revision,'REPORT_REOPENED',NEW.updated_by,NEW.id);
 END IF;RETURN NEW;
END $$;
