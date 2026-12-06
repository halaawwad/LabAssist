SET search_path=labassist_student,public;
-- Preserve only accounts that have actually been members of a legacy project chat.
CREATE TABLE communication_project_history_access (
 conversation_id uuid NOT NULL REFERENCES conversations(id), account_id uuid NOT NULL REFERENCES accounts(id), cutoff_sequence bigint,
 PRIMARY KEY (conversation_id,account_id)
);
INSERT INTO communication_project_history_access
 SELECT m.conversation_id,m.account_id,CASE WHEN m.active THEN NULL ELSE greatest(m.last_read_sequence,COALESCE((SELECT max(x.sequence) FROM chat_messages x JOIN project_students ps ON ps.project_id=c.project_id AND ps.student_id=m.account_id AND ps.left_at IS NOT NULL WHERE x.conversation_id=c.id AND x.created_at<=ps.left_at),0)) END FROM conversation_members m JOIN conversations c ON c.id=m.conversation_id WHERE c.kind='PROJECT'
 ON CONFLICT DO NOTHING;
CREATE FUNCTION communication_remember_project_member() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM conversations WHERE id=NEW.conversation_id AND kind='PROJECT') THEN
  INSERT INTO communication_project_history_access VALUES(NEW.conversation_id,NEW.account_id,CASE WHEN NEW.active THEN NULL ELSE COALESCE((SELECT max(sequence) FROM chat_messages WHERE conversation_id=NEW.conversation_id),0) END)
  ON CONFLICT(conversation_id,account_id) DO UPDATE SET cutoff_sequence=excluded.cutoff_sequence;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER communication_remember_project_member AFTER INSERT OR UPDATE OF active ON conversation_members
 FOR EACH ROW EXECUTE FUNCTION communication_remember_project_member();
CREATE FUNCTION communication_history_access(actor uuid, thread uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM accounts a JOIN conversations c ON c.id=thread
 WHERE a.id=actor AND a.status='ACTIVE' AND
  (communication_active_member(actor,thread) AND conversation_access(actor,thread)
   OR c.kind='PROJECT' AND EXISTS(SELECT 1 FROM communication_project_history_access h WHERE h.conversation_id=thread AND h.account_id=actor)))
$$;
CREATE FUNCTION communication_message_in_history(actor uuid,thread uuid,seq bigint) RETURNS boolean LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT communication_history_access(actor,thread) AND (NOT EXISTS(SELECT 1 FROM conversations WHERE id=thread AND kind='PROJECT') OR EXISTS(SELECT 1 FROM communication_project_history_access WHERE conversation_id=thread AND account_id=actor AND (cutoff_sequence IS NULL OR seq<=cutoff_sequence)))
$$;
ALTER TABLE conversation_members ADD COLUMN muted_until timestamptz;
CREATE OR REPLACE FUNCTION emit_communication_event(key TEXT,event_kind TEXT,actor UUID,subject UUID,target UUID DEFAULT NULL) RETURNS UUID LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE result UUID;project UUID;conversation UUID;message UUID;meeting UUID;submission UUID;feedback UUID;document UUID;recipient UUID;
 recipients UUID[];existing notification_events%ROWTYPE;occurred_at TIMESTAMPTZ;
BEGIN
 CASE event_kind
 WHEN 'MESSAGE' THEN
  message=subject;SELECT m.conversation_id,m.created_at INTO conversation,occurred_at FROM chat_messages m WHERE m.id=message AND m.sender_id=actor;
  IF conversation IS NULL THEN RAISE EXCEPTION 'Notification message source invalid'; END IF;
  SELECT array_agg(account_id) INTO recipients FROM conversation_members WHERE conversation_id=conversation AND active AND (NOT muted OR muted_until<=now()) AND account_id<>actor AND conversation_access(account_id,conversation);
 WHEN 'MEETING_INVITE','MEETING_UPDATED','MEETING_RESPONSE' THEN
  meeting=subject;
  SELECT updated_at INTO occurred_at FROM meetings WHERE id=meeting;
  IF NOT meeting_access(actor,meeting) THEN RAISE EXCEPTION 'Notification meeting source invalid'; END IF;
  IF event_kind='MEETING_RESPONSE' THEN
   SELECT ARRAY[organizer_id] INTO recipients FROM meetings WHERE id=meeting;
   SELECT responded_at INTO occurred_at FROM meeting_participants WHERE meeting_id=meeting AND account_id=actor;
  ELSIF event_kind='MEETING_INVITE' THEN
   IF NOT EXISTS(SELECT 1 FROM meetings WHERE id=meeting AND organizer_id=actor) OR NOT EXISTS(SELECT 1 FROM meeting_participants WHERE meeting_id=meeting AND account_id=target)
   THEN RAISE EXCEPTION 'Invitation target invalid'; END IF;
   recipients=ARRAY[target];
   SELECT invited_at INTO occurred_at FROM meeting_participants WHERE meeting_id=meeting AND account_id=target;
  ELSE
   IF NOT EXISTS(SELECT 1 FROM meetings WHERE id=meeting AND organizer_id=actor) THEN RAISE EXCEPTION 'Organizer event required'; END IF;
   SELECT array_agg(account_id) INTO recipients FROM meeting_participants WHERE meeting_id=meeting AND account_id<>actor;
  END IF;
 WHEN 'REPORT_SUBMITTED' THEN
  submission=subject;SELECT d.project_id,s.submitted_at INTO project,occurred_at FROM report_submissions s JOIN report_documents d ON d.id=s.document_id WHERE s.id=submission AND s.submitted_by=actor;
  IF project IS NULL THEN RAISE EXCEPTION 'Notification report source invalid'; END IF;
  SELECT array_agg(supervisor_id) INTO recipients FROM project_supervisors WHERE project_id=project;
 WHEN 'REPORT_REVIEWED' THEN
  feedback=subject;SELECT d.project_id,f.created_at INTO project,occurred_at FROM report_feedback f JOIN report_submissions s ON s.id=f.submission_id JOIN report_documents d ON d.id=s.document_id WHERE f.id=feedback AND f.created_by=actor;
  IF project IS NULL THEN RAISE EXCEPTION 'Notification feedback source invalid'; END IF;
  SELECT array_agg(student_id) INTO recipients FROM project_students WHERE project_id=project AND left_at IS NULL;
 WHEN 'REPORT_REOPENED' THEN
  document=subject;SELECT project_id,updated_at INTO project,occurred_at FROM report_documents WHERE id=document;
  IF project IS NULL OR NOT project_supervisor(actor,project) THEN RAISE EXCEPTION 'Notification reopen source invalid'; END IF;
  SELECT array_agg(student_id) INTO recipients FROM project_students WHERE project_id=project AND left_at IS NULL;
 ELSE RAISE EXCEPTION 'Unsupported notification source';
 END CASE;
 INSERT INTO notification_events(event_key,kind,actor_id,message_id,meeting_id,submission_id,feedback_id,document_id,data,created_at)
 VALUES(key,event_kind,actor,message,meeting,submission,feedback,document,jsonb_build_object('target',target),COALESCE(occurred_at,clock_timestamp())) ON CONFLICT(event_key) DO NOTHING RETURNING id INTO result;
 IF result IS NULL THEN
  SELECT * INTO existing FROM notification_events WHERE event_key=key;
  IF ROW(existing.kind,existing.actor_id,existing.message_id,existing.meeting_id,existing.submission_id,existing.feedback_id,existing.document_id)
   IS DISTINCT FROM ROW(event_kind,actor,message,meeting,submission,feedback,document) OR existing.data IS DISTINCT FROM jsonb_build_object('target',target) THEN RAISE EXCEPTION 'Notification key reused with different source'; END IF;
  RETURN existing.id;
 END IF;
 FOREACH recipient IN ARRAY COALESCE(recipients,'{}') LOOP
  IF recipient<>actor THEN INSERT INTO notification_inbox(event_id,recipient_id) VALUES(result,recipient) ON CONFLICT DO NOTHING; END IF;
 END LOOP;
 RETURN result;
END $$;
