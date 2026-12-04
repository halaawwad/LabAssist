-- Sprint 5.8-5.10: persistent project-group meetings, requests, revisions, notes and reminders.
-- Forward-only and additive: the historical meetings/meeting_participants tables are extended, never rewritten.
SET search_path=labassist_student,pg_temp;

-- Meeting type: legacy rows keep NULL (unspecified); every Sprint 5 meeting stores one of the three approved types.
ALTER TABLE meetings
 ADD COLUMN meeting_type TEXT CHECK(meeting_type IS NULL OR meeting_type IN ('ONLINE','WORKSHOP','SUPERVISOR_OFFICE')),
 ADD COLUMN series_id UUID,
 ADD COLUMN series_index INT CHECK(series_index IS NULL OR series_index BETWEEN 1 AND 26),
 ADD COLUMN request_id UUID,
 ADD COLUMN schedule_revision INT NOT NULL DEFAULT 0 CHECK(schedule_revision>=0),
 ADD COLUMN cancelled_at TIMESTAMPTZ,
 ADD COLUMN cancelled_by UUID REFERENCES accounts(id),
 ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '' CHECK(length(cancel_reason)<=1000),
 ADD CONSTRAINT meeting_google_meet_link CHECK(meeting_type IS NULL OR meeting_url IS NULL OR (meeting_type='ONLINE' AND meeting_url ~ '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?[^[:space:]]*)?$')),
 ADD CONSTRAINT meeting_cancel_state CHECK((cancelled_at IS NULL OR status='CANCELLED') AND (meeting_type IS NULL OR (status='CANCELLED')=(cancelled_at IS NOT NULL))),
 ADD CONSTRAINT meeting_series_pair CHECK((series_id IS NULL)=(series_index IS NULL));

-- Student responses: CHANGE_REQUESTED is added; proposals are optional and only meaningful for that response.
DO $$ DECLARE name TEXT;BEGIN
 FOR name IN SELECT conname FROM pg_constraint WHERE conrelid='meeting_participants'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%PENDING%ACCEPTED%DECLINED%' AND pg_get_constraintdef(oid) NOT LIKE '%responded_at%' LOOP
  EXECUTE format('ALTER TABLE meeting_participants DROP CONSTRAINT %I',name);
 END LOOP;
END $$;
ALTER TABLE meeting_participants
 ADD CONSTRAINT meeting_participant_response CHECK(response IN ('PENDING','ACCEPTED','DECLINED','CHANGE_REQUESTED')),
 ADD COLUMN response_note TEXT NOT NULL DEFAULT '' CHECK(length(response_note)<=1000),
 ADD COLUMN responded_schedule_revision INT,
 ADD COLUMN proposed_starts_at TIMESTAMPTZ,
 ADD COLUMN proposed_ends_at TIMESTAMPTZ,
 ADD COLUMN proposed_type TEXT CHECK(proposed_type IS NULL OR proposed_type IN ('ONLINE','WORKSHOP','SUPERVISOR_OFFICE')),
 ADD CONSTRAINT meeting_participant_proposal CHECK((proposed_starts_at IS NULL)=(proposed_ends_at IS NULL) AND (proposed_ends_at IS NULL OR proposed_ends_at>proposed_starts_at)
  AND (response='CHANGE_REQUESTED' OR proposed_starts_at IS NULL AND proposed_type IS NULL));

-- Legacy automatic notification triggers emitted generic events with no recipient policy for requests, cancellations or
-- reminders. The meeting service now writes explicit, idempotent notifications in the same transaction.
DROP TRIGGER IF EXISTS invitation_notification ON meeting_participants;
DROP TRIGGER IF EXISTS meeting_notification ON meetings;

CREATE TABLE meeting_series (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),organizer_id UUID NOT NULL REFERENCES accounts(id),project_id UUID NOT NULL REFERENCES projects(id),
 request_key UUID NOT NULL,request_payload JSONB NOT NULL CHECK(jsonb_typeof(request_payload)='object'),
 occurrences INT NOT NULL CHECK(occurrences BETWEEN 2 AND 26),time_zone TEXT NOT NULL DEFAULT 'Asia/Hebron',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),UNIQUE(organizer_id,request_key)
);
ALTER TABLE meetings ADD CONSTRAINT meetings_series_fk FOREIGN KEY(series_id) REFERENCES meeting_series(id);
CREATE UNIQUE INDEX meeting_series_occurrence ON meetings(series_id,series_index) WHERE series_id IS NOT NULL;

CREATE TABLE meeting_requests (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),project_id UUID NOT NULL REFERENCES projects(id),
 requested_by UUID NOT NULL REFERENCES accounts(id),supervisor_id UUID NOT NULL REFERENCES accounts(id),
 request_key UUID NOT NULL,title TEXT NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 220),agenda TEXT NOT NULL DEFAULT '' CHECK(length(agenda)<=4000),
 meeting_type TEXT NOT NULL CHECK(meeting_type IN ('ONLINE','WORKSHOP','SUPERVISOR_OFFICE')),
 starts_at TIMESTAMPTZ NOT NULL,ends_at TIMESTAMPTZ NOT NULL CHECK(ends_at>starts_at),
 recurrence_occurrences INT CHECK(recurrence_occurrences IS NULL OR recurrence_occurrences BETWEEN 2 AND 26),
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CHANGES_PROPOSED','ACCEPTED','DECLINED','WITHDRAWN')),
 response_note TEXT NOT NULL DEFAULT '' CHECK(length(response_note)<=1000),
 proposed_starts_at TIMESTAMPTZ,proposed_ends_at TIMESTAMPTZ,
 proposed_type TEXT CHECK(proposed_type IS NULL OR proposed_type IN ('ONLINE','WORKSHOP','SUPERVISOR_OFFICE')),
 meeting_id UUID REFERENCES meetings(id),series_id UUID REFERENCES meeting_series(id),
 responded_by UUID REFERENCES accounts(id),responded_at TIMESTAMPTZ,revision INT NOT NULL DEFAULT 0 CHECK(revision>=0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(requested_by,request_key),
 CHECK((proposed_starts_at IS NULL)=(proposed_ends_at IS NULL) AND (proposed_ends_at IS NULL OR proposed_ends_at>proposed_starts_at)),
 CHECK((status='ACCEPTED')=(meeting_id IS NOT NULL)),
 CHECK(status IN ('PENDING','WITHDRAWN') OR responded_at IS NOT NULL)
);
CREATE INDEX meeting_request_supervisor ON meeting_requests(supervisor_id,status,created_at DESC);
CREATE INDEX meeting_request_project ON meeting_requests(project_id,created_at DESC);
ALTER TABLE meetings ADD CONSTRAINT meetings_request_fk FOREIGN KEY(request_id) REFERENCES meeting_requests(id);

CREATE TABLE meeting_request_history (
 id BIGSERIAL PRIMARY KEY,request_id UUID NOT NULL REFERENCES meeting_requests(id),actor_id UUID NOT NULL REFERENCES accounts(id),
 action TEXT NOT NULL CHECK(action IN ('SUBMITTED','UPDATED','WITHDRAWN','CHANGES_PROPOSED','DECLINED','ACCEPTED')),
 note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=1000),data JSONB NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(data)='object'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX meeting_request_history_request ON meeting_request_history(request_id,id);

-- Every committed meeting version is preserved; acceptance applies to schedule_revision only.
CREATE TABLE meeting_revisions (
 meeting_id UUID NOT NULL REFERENCES meetings(id),revision INT NOT NULL,schedule_revision INT NOT NULL,
 title TEXT NOT NULL,agenda TEXT NOT NULL,meeting_type TEXT,starts_at TIMESTAMPTZ NOT NULL,ends_at TIMESTAMPTZ NOT NULL,
 location TEXT NOT NULL,meeting_url TEXT,status TEXT NOT NULL,changed_by UUID NOT NULL REFERENCES accounts(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(meeting_id,revision)
);
CREATE FUNCTION meeting_revision_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 INSERT INTO meeting_revisions(meeting_id,revision,schedule_revision,title,agenda,meeting_type,starts_at,ends_at,location,meeting_url,status,changed_by)
 VALUES(NEW.id,NEW.revision,NEW.schedule_revision,NEW.title,NEW.agenda,NEW.meeting_type,NEW.starts_at,NEW.ends_at,NEW.location,NEW.meeting_url,NEW.status,COALESCE(NEW.cancelled_by,NEW.updated_by))
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER meeting_revision_history AFTER INSERT OR UPDATE ON meetings FOR EACH ROW EXECUTE FUNCTION meeting_revision_snapshot();
INSERT INTO meeting_revisions(meeting_id,revision,schedule_revision,title,agenda,meeting_type,starts_at,ends_at,location,meeting_url,status,changed_by,created_at)
SELECT id,revision,schedule_revision,title,agenda,meeting_type,starts_at,ends_at,location,meeting_url,status,updated_by,updated_at FROM meetings ON CONFLICT DO NOTHING;

CREATE TABLE meeting_response_history (
 id BIGSERIAL PRIMARY KEY,meeting_id UUID NOT NULL REFERENCES meetings(id),account_id UUID NOT NULL REFERENCES accounts(id),
 schedule_revision INT NOT NULL,response TEXT NOT NULL CHECK(response IN ('PENDING','ACCEPTED','DECLINED','CHANGE_REQUESTED')),
 note TEXT NOT NULL DEFAULT '',proposed_starts_at TIMESTAMPTZ,proposed_ends_at TIMESTAMPTZ,proposed_type TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX meeting_response_history_meeting ON meeting_response_history(meeting_id,id);

CREATE TABLE meeting_notes (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),meeting_id UUID NOT NULL REFERENCES meetings(id),author_id UUID NOT NULL REFERENCES accounts(id),
 visibility TEXT NOT NULL CHECK(visibility IN ('PRIVATE','PUBLIC')),body TEXT NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 4000),
 revision INT NOT NULL DEFAULT 0 CHECK(revision>=0),created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),deleted_at TIMESTAMPTZ
);
CREATE INDEX meeting_notes_meeting ON meeting_notes(meeting_id,created_at) WHERE deleted_at IS NULL;

-- Reminders are materialized per confirmed schedule revision and claimed with SKIP LOCKED, so several API instances can
-- process them without duplicate notifications.
CREATE TABLE meeting_reminders (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),meeting_id UUID NOT NULL REFERENCES meetings(id),account_id UUID NOT NULL REFERENCES accounts(id),
 kind TEXT NOT NULL CHECK(kind IN ('24H','15M')),schedule_revision INT NOT NULL,due_at TIMESTAMPTZ NOT NULL,
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENT','CANCELLED','SKIPPED')),
 processed_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(meeting_id,account_id,kind,schedule_revision),CHECK((status='PENDING')=(processed_at IS NULL))
);
CREATE INDEX meeting_reminders_due ON meeting_reminders(due_at) WHERE status='PENDING';

-- Notifications: request events reference the request; reminders/confirmation/cancellation reference the meeting.
ALTER TABLE notification_events ADD COLUMN meeting_request_id UUID REFERENCES meeting_requests(id);
ALTER TABLE notification_events DROP CONSTRAINT notification_kind_source, DROP CONSTRAINT notification_source_count, DROP CONSTRAINT notification_source_meeting;
ALTER TABLE notification_events
 ADD CONSTRAINT notification_kind_source CHECK(kind IN ('MESSAGE','MEETING_INVITE','MEETING_UPDATED','MEETING_RESPONSE','REPORT_SUBMITTED','REPORT_REVIEWED','REPORT_REOPENED','WORKSHOP_UPDATE',
  'MEETING_REQUEST','MEETING_REQUEST_RESPONSE','MEETING_CONFIRMED','MEETING_RESCHEDULED','MEETING_CANCELLED','MEETING_REMINDER')),
 ADD CONSTRAINT notification_source_count CHECK(num_nonnulls(message_id,meeting_id,submission_id,feedback_id,document_id,workshop_record_id,meeting_request_id)=1),
 ADD CONSTRAINT notification_source_meeting CHECK((kind IN ('MEETING_INVITE','MEETING_UPDATED','MEETING_RESPONSE','MEETING_CONFIRMED','MEETING_RESCHEDULED','MEETING_CANCELLED','MEETING_REMINDER'))=(meeting_id IS NOT NULL)),
 ADD CONSTRAINT notification_source_meeting_request CHECK((kind IN ('MEETING_REQUEST','MEETING_REQUEST_RESPONSE'))=(meeting_request_id IS NOT NULL));

CREATE FUNCTION meeting_request_access(actor UUID,request UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path=labassist_student,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM meeting_requests r JOIN accounts a ON a.id=actor AND a.status='ACTIVE'
  WHERE r.id=request AND (r.supervisor_id=actor AND project_supervisor(actor,r.project_id) OR team_member(actor,r.project_id)))
$$;

-- Database-level guard for the Sprint 5 lifecycle: an organizer of a typed meeting must supervise its single project.
CREATE FUNCTION meeting_project_scope() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF NEW.meeting_type IS NOT NULL AND (NEW.project_id IS NULL OR NOT EXISTS(SELECT 1 FROM accounts WHERE id=NEW.organizer_id AND role='SUPERVISOR')
   OR TG_OP='INSERT' AND NOT project_supervisor(NEW.organizer_id,NEW.project_id)) THEN
  RAISE EXCEPTION 'Only a project supervisor can schedule a project meeting';
 END IF;
 IF TG_OP='UPDATE' AND OLD.meeting_type IS NOT NULL AND NEW.meeting_type IS NULL THEN RAISE EXCEPTION 'Meeting type is required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER meeting_project_scope BEFORE INSERT OR UPDATE ON meetings FOR EACH ROW EXECUTE FUNCTION meeting_project_scope();
CREATE INDEX meeting_organizer_time ON meetings(organizer_id,starts_at) WHERE status='SCHEDULED';

-- Recipient scope for the new meeting notification kinds. Reminders and confirmations may reach the acting participant.
CREATE OR REPLACE FUNCTION notification_recipient_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE event notification_events%ROWTYPE;allowed BOOLEAN;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Notification history cannot be deleted; dismiss it'; END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.event_id,NEW.recipient_id) IS DISTINCT FROM ROW(OLD.event_id,OLD.recipient_id) OR
   OLD.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at OR
   OLD.dismissed_at IS NOT NULL AND NEW.dismissed_at IS DISTINCT FROM OLD.dismissed_at
  THEN RAISE EXCEPTION 'Notification identity and first-read state are immutable'; END IF;RETURN NEW;
 END IF;
 SELECT * INTO event FROM notification_events WHERE id=NEW.event_id;
 IF NEW.recipient_id=event.actor_id AND event.kind NOT IN ('MEETING_REMINDER','MEETING_CONFIRMED') THEN RAISE EXCEPTION 'No self notification'; END IF;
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
 END CASE;
 IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Notification recipient scope invalid'; END IF;RETURN NEW;
END $$;
