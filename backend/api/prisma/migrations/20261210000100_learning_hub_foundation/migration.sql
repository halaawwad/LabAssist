BEGIN;
SET LOCAL search_path=labassist_student,pg_temp;

-- Department Head semester configuration, one per academic term.
CREATE TABLE semester_settings (
 term_id uuid PRIMARY KEY REFERENCES academic_terms(id),
 semester_type text NOT NULL CONSTRAINT semester_settings_type CHECK(semester_type IN ('REGULAR','SUMMER')),
 starts_on date NOT NULL,
 ends_on date NOT NULL,
 updated_by uuid NOT NULL REFERENCES accounts(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT semester_settings_dates CHECK(ends_on>starts_on AND ends_on-starts_on<=366)
);

-- Learning Hub workspaces belong to one official graduation group (projects).
CREATE TABLE learning_workspaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id),
 title text NOT NULL CONSTRAINT learning_workspace_title CHECK(length(btrim(title)) BETWEEN 1 AND 120),
 focus text NOT NULL DEFAULT 'HARDWARE' CONSTRAINT learning_workspace_focus CHECK(focus IN ('HARDWARE','EMBEDDED','HARDWARE_EMBEDDED')),
 status text NOT NULL DEFAULT 'ACTIVE' CONSTRAINT learning_workspace_status CHECK(status IN ('ACTIVE','ARCHIVED')),
 core_idea text NOT NULL DEFAULT '' CONSTRAINT learning_workspace_core_idea CHECK(length(core_idea)<=4000),
 implementation_notes text NOT NULL DEFAULT '' CONSTRAINT learning_workspace_notes CHECK(length(implementation_notes)<=8000),
 source_analysis_id uuid REFERENCES project_ai_analyses(id),
 adopted_snapshot jsonb,
 adopted_at timestamptz,
 adopted_by uuid REFERENCES accounts(id),
 created_by uuid NOT NULL REFERENCES accounts(id),
 updated_by uuid NOT NULL REFERENCES accounts(id),
 archived_by uuid REFERENCES accounts(id),
 archived_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT learning_workspace_archive_state CHECK((status='ARCHIVED')=(archived_at IS NOT NULL) AND (archived_at IS NULL)=(archived_by IS NULL)),
 CONSTRAINT learning_workspace_adoption_state CHECK(num_nulls(source_analysis_id,adopted_snapshot,adopted_at,adopted_by) IN (0,4))
);
CREATE INDEX learning_workspaces_project_idx ON learning_workspaces(project_id,status);

-- Equal-permission membership; leaving keeps the row so shared contributions stay attributed.
CREATE TABLE learning_workspace_members (
 workspace_id uuid NOT NULL REFERENCES learning_workspaces(id),
 account_id uuid NOT NULL REFERENCES accounts(id),
 joined_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz,
 PRIMARY KEY(workspace_id,account_id)
);
CREATE INDEX learning_workspace_members_account_idx ON learning_workspace_members(account_id) WHERE left_at IS NULL;

CREATE TABLE learning_workspace_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES learning_workspaces(id),
 invitee_id uuid NOT NULL REFERENCES accounts(id),
 inviter_id uuid NOT NULL REFERENCES accounts(id),
 status text NOT NULL DEFAULT 'PENDING' CONSTRAINT learning_invitation_status CHECK(status IN ('PENDING','ACCEPTED','DECLINED','CANCELLED')),
 created_at timestamptz NOT NULL DEFAULT now(),
 responded_at timestamptz,
 CONSTRAINT learning_invitation_not_self CHECK(invitee_id<>inviter_id),
 CONSTRAINT learning_invitation_response CHECK((status='PENDING')=(responded_at IS NULL))
);
CREATE UNIQUE INDEX learning_invitation_one_pending ON learning_workspace_invitations(workspace_id,invitee_id) WHERE status='PENDING';
CREATE INDEX learning_invitation_invitee_idx ON learning_workspace_invitations(invitee_id) WHERE status='PENDING';

-- Learning Hub owned inbox (kept separate from the shared notification_events pipeline).
CREATE TABLE learning_hub_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 recipient_id uuid NOT NULL REFERENCES accounts(id),
 actor_id uuid NOT NULL REFERENCES accounts(id),
 workspace_id uuid NOT NULL REFERENCES learning_workspaces(id),
 invitation_id uuid REFERENCES learning_workspace_invitations(id),
 kind text NOT NULL CONSTRAINT learning_notification_kind CHECK(kind IN ('INVITED','INVITATION_ACCEPTED','INVITATION_DECLINED','INVITATION_CANCELLED','MEMBER_LEFT','WORKSPACE_ARCHIVED','WORKSPACE_RESTORED','PROJECT_ADOPTED')),
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 CONSTRAINT learning_notification_not_self CHECK(recipient_id<>actor_id)
);
CREATE INDEX learning_hub_notifications_recipient_idx ON learning_hub_notifications(recipient_id,created_at DESC);

CREATE FUNCTION learning_workspace_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.project_id<>OLD.project_id OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at THEN RAISE EXCEPTION 'Learning workspace identity is immutable'; END IF;
  IF OLD.source_analysis_id IS NOT NULL AND ROW(NEW.source_analysis_id,NEW.adopted_snapshot,NEW.adopted_at,NEW.adopted_by,NEW.core_idea) IS DISTINCT FROM ROW(OLD.source_analysis_id,OLD.adopted_snapshot,OLD.adopted_at,OLD.adopted_by,OLD.core_idea) THEN RAISE EXCEPTION 'Adopted project core idea is preserved'; END IF;
 END IF;
 IF NEW.source_analysis_id IS NOT NULL AND (TG_OP='INSERT' OR OLD.source_analysis_id IS NULL) AND NOT EXISTS(SELECT 1 FROM project_ai_analyses a WHERE a.id=NEW.source_analysis_id AND a.project_id=NEW.project_id) THEN
  RAISE EXCEPTION 'Adopted analysis must belong to the workspace group';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER learning_workspace_guard BEFORE INSERT OR UPDATE ON learning_workspaces FOR EACH ROW EXECUTE FUNCTION learning_workspace_guard();

CREATE FUNCTION learning_member_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE project uuid;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Learning workspace membership history cannot be deleted'; END IF;
 IF TG_OP='UPDATE' AND ROW(NEW.workspace_id,NEW.account_id) IS DISTINCT FROM ROW(OLD.workspace_id,OLD.account_id) THEN RAISE EXCEPTION 'Membership identity is immutable'; END IF;
 IF NEW.left_at IS NULL THEN
  SELECT project_id INTO project FROM learning_workspaces WHERE id=NEW.workspace_id;
  IF NOT team_member(NEW.account_id,project) THEN RAISE EXCEPTION 'Only official group members can join this workspace'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER learning_member_guard BEFORE INSERT OR UPDATE OR DELETE ON learning_workspace_members FOR EACH ROW EXECUTE FUNCTION learning_member_guard();

CREATE FUNCTION learning_invitation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE project uuid;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invitation history cannot be deleted'; END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.workspace_id,NEW.invitee_id,NEW.inviter_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.workspace_id,OLD.invitee_id,OLD.inviter_id,OLD.created_at) OR OLD.status<>'PENDING' THEN RAISE EXCEPTION 'Answered invitations are immutable'; END IF;
  RETURN NEW;
 END IF;
 SELECT project_id INTO project FROM learning_workspaces WHERE id=NEW.workspace_id;
 IF NOT team_member(NEW.invitee_id,project) OR NOT team_member(NEW.inviter_id,project) THEN RAISE EXCEPTION 'Invitations are limited to official group members'; END IF;
 IF NOT EXISTS(SELECT 1 FROM learning_workspace_members WHERE workspace_id=NEW.workspace_id AND account_id=NEW.inviter_id AND left_at IS NULL) THEN RAISE EXCEPTION 'Only workspace members can invite'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER learning_invitation_guard BEFORE INSERT OR UPDATE OR DELETE ON learning_workspace_invitations FOR EACH ROW EXECUTE FUNCTION learning_invitation_guard();

REVOKE ALL ON semester_settings,learning_workspaces,learning_workspace_members,learning_workspace_invitations,learning_hub_notifications FROM PUBLIC;
REVOKE ALL ON FUNCTION learning_workspace_guard(),learning_member_guard(),learning_invitation_guard() FROM PUBLIC;
COMMIT;
