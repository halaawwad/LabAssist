-- Open windows allow a new editable draft; immutable submitted versions remain unchanged until explicit resubmission.
CREATE OR REPLACE FUNCTION report_document_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE student_actor BOOLEAN;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Report history cannot be deleted; discard the draft'; END IF;
 IF EXISTS(SELECT 1 FROM projects WHERE id=NEW.project_id AND status IN ('COMPLETED','ARCHIVED')) THEN RAISE EXCEPTION 'Completed project reports are read only'; END IF;
 student_actor=report_student_can_write(NEW.updated_by,NEW.project_id);
 IF TG_OP='INSERT' THEN
  IF NOT student_actor OR NEW.created_by<>NEW.updated_by OR NEW.state<>'DRAFT' OR NEW.revision<>0 THEN RAISE EXCEPTION 'Report starts as a teammate draft'; END IF;
 ELSE
  IF ROW(NEW.id,NEW.seed_key,NEW.project_id,NEW.kind,NEW.period_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM
     ROW(OLD.id,OLD.seed_key,OLD.project_id,OLD.kind,OLD.period_id,OLD.created_by,OLD.created_at) THEN RAISE EXCEPTION 'Report identity is immutable'; END IF;
  IF NOT student_actor THEN
   IF NOT project_supervisor(NEW.updated_by,NEW.project_id) OR OLD.kind='WEEKLY' OR OLD.state<>'SUBMITTED' OR NEW.state<>'DRAFT'
    OR ROW(NEW.draft_content,NEW.appearance,NEW.template_id,NEW.template_version,NEW.imported_file_id,NEW.deleted_at) IS DISTINCT FROM
       ROW(OLD.draft_content,OLD.appearance,OLD.template_id,OLD.template_version,OLD.imported_file_id,OLD.deleted_at)
    OR NOT report_is_open(NEW.project_id,NEW.kind) THEN RAISE EXCEPTION 'Only supervisor may reopen a submitted final or presentation'; END IF;
  ELSIF OLD.state='SUBMITTED' AND NEW.state='DRAFT' THEN
   IF OLD.kind='WEEKLY' THEN
    IF EXISTS(SELECT 1 FROM report_submissions WHERE document_id=OLD.id AND state='SUBMITTED') THEN RAISE EXCEPTION 'Submitted document is locked'; END IF;
   ELSIF OLD.kind NOT IN ('FINAL','PRESENTATION') OR NOT report_is_open(NEW.project_id,NEW.kind) THEN RAISE EXCEPTION 'Submitted document is locked'; END IF;
  ELSIF OLD.state='SUBMITTED' THEN RAISE EXCEPTION 'Submitted document is locked';
  END IF;
  IF NEW.state='SUBMITTED' AND (NEW.draft_content<>OLD.draft_content OR NEW.appearance<>OLD.appearance OR
   ROW(NEW.template_id,NEW.template_version,NEW.imported_file_id) IS DISTINCT FROM ROW(OLD.template_id,OLD.template_version,OLD.imported_file_id)
   OR NOT EXISTS(SELECT 1 FROM report_submissions WHERE document_id=OLD.id AND state='SUBMITTED')) THEN RAISE EXCEPTION 'Submission requires a frozen version'; END IF;
  NEW.revision=OLD.revision+1;
 END IF;
 IF NEW.kind='WEEKLY' AND NOT EXISTS(SELECT 1 FROM reporting_periods r JOIN projects p ON p.term_id=r.term_id WHERE r.id=NEW.period_id AND p.id=NEW.project_id) THEN RAISE EXCEPTION 'Weekly period belongs to another term'; END IF;
 IF NEW.kind<>'WEEKLY' AND student_actor AND NEW.state='DRAFT' AND NOT report_is_open(NEW.project_id,NEW.kind) THEN RAISE EXCEPTION 'Supervisor has not opened this document'; END IF;
 IF NEW.template_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM presentation_templates WHERE id=NEW.template_id AND version=NEW.template_version AND is_active) THEN RAISE EXCEPTION 'Presentation template unavailable'; END IF;
 IF NEW.imported_file_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM files f WHERE f.id=NEW.imported_file_id AND team_member(f.uploaded_by,NEW.project_id)
  AND f.status='READY' AND f.mime_type='application/vnd.openxmlformats-officedocument.presentationml.presentation') THEN RAISE EXCEPTION 'Imported presentation must be a ready team PPTX'; END IF;
 IF NOT report_content_valid(NEW.kind,NEW.draft_content) THEN RAISE EXCEPTION 'Invalid report content'; END IF;
 NEW.updated_at=clock_timestamp();RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION save_report_draft(actor UUID,document UUID,expected_revision INT,content JSONB,style JSONB DEFAULT '{}',template TEXT DEFAULT NULL,template_revision INT DEFAULT NULL,imported UUID DEFAULT NULL,assets JSONB DEFAULT '[]')
RETURNS UUID LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE doc report_documents%ROWTYPE;version UUID;asset JSONB;
BEGIN
 SELECT * INTO doc FROM report_documents WHERE id=document FOR UPDATE;
 IF NOT FOUND OR NOT report_student_can_write(actor,doc.project_id) THEN RAISE EXCEPTION 'Current teammate required'; END IF;
 IF expected_revision IS NULL OR expected_revision<>doc.revision THEN RAISE EXCEPTION 'Report revision conflict'; END IF;
 IF doc.state<>'DRAFT' AND NOT (doc.state='SUBMITTED' AND doc.kind IN ('FINAL','PRESENTATION') AND report_is_open(doc.project_id,doc.kind)) THEN RAISE EXCEPTION 'Submitted document is locked'; END IF;
 IF jsonb_typeof(assets) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Assets must be an array'; END IF;
 UPDATE report_documents SET state='DRAFT',draft_content=content,appearance=style,template_id=template,template_version=template_revision,imported_file_id=imported,updated_by=actor,deleted_at=NULL WHERE id=document RETURNING * INTO doc;
 SELECT id INTO version FROM report_versions WHERE document_id=document AND document_revision=doc.revision;
 FOR asset IN SELECT value FROM jsonb_array_elements(assets) LOOP
  INSERT INTO report_version_files(version_id,file_id,purpose,content_key,attached_by,storage_key,original_name,mime_type,byte_size,sha256)
  VALUES(version,(asset->>'file_id')::uuid,asset->>'purpose',COALESCE(asset->>'content_key',''),actor,'','','',0,repeat('0',64));
 END LOOP;
 RETURN version;
END $$;
