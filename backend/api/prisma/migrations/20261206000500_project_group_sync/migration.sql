SET search_path=labassist_student,public;
-- Snapshot only official membership. Manual removals do not change this snapshot.
CREATE TABLE communication_official_group_members (
 conversation_id uuid NOT NULL REFERENCES conversations(id), account_id uuid NOT NULL REFERENCES accounts(id),
 PRIMARY KEY(conversation_id,account_id)
);
CREATE TABLE communication_automatic_group_titles (
 conversation_id uuid PRIMARY KEY REFERENCES conversations(id), title text NOT NULL
);
CREATE FUNCTION sync_automatic_communication_groups(project uuid) RETURNS void LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE p projects%ROWTYPE; creator uuid; g record; person record; supervisor_count integer; desired_title text;
BEGIN
 SELECT * INTO p FROM projects WHERE id=project FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT id INTO creator FROM accounts WHERE status='ACTIVE' AND id=p.formed_by;
 IF creator IS NULL THEN SELECT a.id INTO creator FROM accounts a WHERE a.status='ACTIVE' ORDER BY a.id LIMIT 1; END IF;
 IF creator IS NULL THEN RETURN; END IF;
 SELECT count(*) INTO supervisor_count FROM project_supervisors WHERE project_id=project;
 INSERT INTO conversations(kind,group_scope,group_project_id,name,created_by)
 VALUES ('GROUP','PROJECT_STUDENTS',project,left(p.name || ' — Team',220),creator)
 ON CONFLICT DO NOTHING;
 FOR person IN SELECT ps.supervisor_id,a.full_name FROM project_supervisors ps JOIN accounts a ON a.id=ps.supervisor_id WHERE ps.project_id=project LOOP
  desired_title := CASE WHEN supervisor_count=1 THEN p.name || ' — Supervision' ELSE p.name || ' — ' || person.full_name END;
  INSERT INTO conversations(kind,group_scope,group_project_id,group_supervisor_id,name,created_by)
  VALUES ('GROUP','PROJECT_SUPERVISOR',project,person.supervisor_id,left(desired_title,220),creator) ON CONFLICT DO NOTHING;
 END LOOP;
 FOR g IN SELECT id,group_scope,group_supervisor_id FROM conversations WHERE group_project_id=project AND group_scope IN ('PROJECT_STUDENTS','PROJECT_SUPERVISOR') LOOP
  IF g.group_scope='PROJECT_STUDENTS' THEN desired_title:=left(p.name || ' — Team',220);
  ELSE
   SELECT left(CASE WHEN supervisor_count=1 THEN p.name || ' — Supervision' ELSE p.name || ' — ' || a.full_name END,220) INTO desired_title FROM accounts a WHERE a.id=g.group_supervisor_id;
  END IF;
  UPDATE conversations c SET name=desired_title FROM communication_automatic_group_titles t WHERE c.id=g.id AND t.conversation_id=g.id AND c.name=t.title AND c.name<>desired_title;
  INSERT INTO communication_automatic_group_titles VALUES(g.id,desired_title) ON CONFLICT(conversation_id) DO UPDATE SET title=excluded.title;
  -- Membership changes are applied only when the official assignment set changes.
  FOR person IN
   WITH desired AS (
    SELECT s.student_id AS id FROM project_students s JOIN accounts a ON a.id=s.student_id AND a.status='ACTIVE'
    WHERE s.project_id=project AND s.left_at IS NULL AND (g.group_scope='PROJECT_STUDENTS' OR s.supervisor_id=g.group_supervisor_id)
      AND (g.group_scope='PROJECT_STUDENTS' OR EXISTS(SELECT 1 FROM project_supervisors x WHERE x.project_id=project AND x.supervisor_id=g.group_supervisor_id))
    UNION SELECT ps.supervisor_id FROM project_supervisors ps JOIN accounts a ON a.id=ps.supervisor_id AND a.status='ACTIVE'
     WHERE ps.project_id=project AND g.group_scope='PROJECT_SUPERVISOR' AND ps.supervisor_id=g.group_supervisor_id
   ) SELECT id FROM desired WHERE NOT EXISTS(SELECT 1 FROM communication_official_group_members o WHERE o.conversation_id=g.id AND o.account_id=desired.id)
  LOOP
   INSERT INTO conversation_members(conversation_id,account_id) VALUES(g.id,person.id)
    ON CONFLICT(conversation_id,account_id) DO UPDATE SET active=true WHERE NOT conversation_members.active;
   INSERT INTO communication_official_group_members VALUES(g.id,person.id) ON CONFLICT DO NOTHING;
  END LOOP;
  FOR person IN SELECT o.account_id AS id FROM communication_official_group_members o WHERE o.conversation_id=g.id AND NOT (
   (g.group_scope='PROJECT_STUDENTS' AND EXISTS(SELECT 1 FROM project_students s JOIN accounts a ON a.id=s.student_id AND a.status='ACTIVE' WHERE s.project_id=project AND s.student_id=o.account_id AND s.left_at IS NULL)) OR
   (g.group_scope='PROJECT_SUPERVISOR' AND EXISTS(SELECT 1 FROM project_supervisors ps JOIN accounts a ON a.id=ps.supervisor_id AND a.status='ACTIVE' WHERE ps.project_id=project AND ps.supervisor_id=g.group_supervisor_id) AND
    (o.account_id=g.group_supervisor_id OR EXISTS(SELECT 1 FROM project_students s JOIN accounts a ON a.id=s.student_id AND a.status='ACTIVE' WHERE s.project_id=project AND s.student_id=o.account_id AND s.supervisor_id=g.group_supervisor_id AND s.left_at IS NULL)))
  ) LOOP
   UPDATE conversation_members SET active=false WHERE conversation_id=g.id AND account_id=person.id AND active;
   DELETE FROM communication_official_group_members WHERE conversation_id=g.id AND account_id=person.id;
  END LOOP;
 END LOOP;
END $$;
CREATE FUNCTION automatic_communication_groups_trigger() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='projects' THEN PERFORM sync_automatic_communication_groups(NEW.id); RETURN NEW; END IF;
 IF TG_OP<>'INSERT' THEN PERFORM sync_automatic_communication_groups(OLD.project_id); END IF;
 IF TG_OP='INSERT' OR (TG_OP='UPDATE' AND NEW.project_id IS DISTINCT FROM OLD.project_id) THEN PERFORM sync_automatic_communication_groups(NEW.project_id); END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER automatic_groups_project AFTER INSERT ON projects FOR EACH ROW EXECUTE FUNCTION automatic_communication_groups_trigger();
CREATE TRIGGER automatic_groups_project_rename AFTER UPDATE OF name ON projects FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name) EXECUTE FUNCTION automatic_communication_groups_trigger();
CREATE TRIGGER automatic_groups_students AFTER INSERT OR UPDATE OR DELETE ON project_students FOR EACH ROW EXECUTE FUNCTION automatic_communication_groups_trigger();
CREATE TRIGGER automatic_groups_supervisors AFTER INSERT OR UPDATE OR DELETE ON project_supervisors FOR EACH ROW EXECUTE FUNCTION automatic_communication_groups_trigger();
DO $$ DECLARE p uuid; BEGIN FOR p IN SELECT id FROM projects ORDER BY id LOOP PERFORM sync_automatic_communication_groups(p); END LOOP; END $$;
