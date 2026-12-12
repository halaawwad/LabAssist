BEGIN;
SET LOCAL search_path=labassist_student,pg_temp;

-- Databases that applied the Learning Hub migrations before 20261208000800_generation_notifications had that
-- migration rebuild the shared notification constraints and recipient guard without the LEARNING_HUB kind.
-- Re-extend them in place only where missing; on every other database this migration changes nothing.
DO $$
DECLARE def text; fn text;
BEGIN
 SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conname='notification_kind_source' AND conrelid='labassist_student.notification_events'::regclass;
 IF def IS NULL OR position('ARRAY[' IN def)=0 THEN RAISE EXCEPTION 'notification_kind_source has an unexpected shape'; END IF;
 IF position('''LEARNING_HUB''' IN def)=0 THEN
  EXECUTE 'ALTER TABLE labassist_student.notification_events DROP CONSTRAINT notification_kind_source, ADD CONSTRAINT notification_kind_source '||replace(def,'ARRAY[','ARRAY[''LEARNING_HUB''::text, ');
 END IF;
 SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conname='notification_source_count' AND conrelid='labassist_student.notification_events'::regclass;
 IF def IS NULL OR position('num_nonnulls(' IN def)=0 THEN RAISE EXCEPTION 'notification_source_count has an unexpected shape'; END IF;
 IF position('learning_workspace_id' IN def)=0 THEN
  EXECUTE 'ALTER TABLE labassist_student.notification_events DROP CONSTRAINT notification_source_count, ADD CONSTRAINT notification_source_count '||replace(def,'num_nonnulls(','num_nonnulls(learning_workspace_id, ');
 END IF;
 fn := pg_get_functiondef('labassist_student.notification_recipient_guard'::regproc);
 IF (length(fn)-length(replace(fn,'END CASE;','')))/9<>1 THEN RAISE EXCEPTION 'notification_recipient_guard has an unexpected shape'; END IF;
 IF position('''LEARNING_HUB''' IN fn)=0 THEN
  EXECUTE replace(fn,'END CASE;',E'WHEN ''LEARNING_HUB'' THEN SELECT team_member(NEW.recipient_id,w.project_id) INTO allowed FROM learning_workspaces w WHERE w.id=event.learning_workspace_id;\n END CASE;');
 END IF;
END $$;
COMMIT;
