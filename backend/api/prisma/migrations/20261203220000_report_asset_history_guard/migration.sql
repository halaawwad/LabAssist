-- Preserve project-owned report assets after membership transfer; old versions remain immutable.
CREATE OR REPLACE FUNCTION report_file_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE doc report_documents%ROWTYPE;asset files%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Version assets are immutable'; END IF;
 SELECT d.* INTO doc FROM report_documents d JOIN report_versions v ON v.document_id=d.id WHERE v.id=NEW.version_id FOR UPDATE OF d;
 IF NOT FOUND OR doc.state<>'DRAFT' OR NOT report_student_can_write(NEW.attached_by,doc.project_id)
  OR EXISTS(SELECT 1 FROM report_submissions WHERE version_id=NEW.version_id) THEN RAISE EXCEPTION 'Assets require an unsubmitted team draft version'; END IF;
 SELECT * INTO asset FROM files WHERE id=NEW.file_id;
 IF NOT FOUND OR asset.status<>'READY' OR asset.sha256 IS NULL OR NOT (team_member(asset.uploaded_by,doc.project_id) OR EXISTS(SELECT 1 FROM report_version_files old_asset JOIN report_versions old_version ON old_version.id=old_asset.version_id JOIN report_documents old_document ON old_document.id=old_version.document_id WHERE old_asset.file_id=asset.id AND old_document.project_id=doc.project_id)) THEN RAISE EXCEPTION 'Asset must be a ready hashed team file'; END IF;
 IF NEW.purpose IN ('IMAGE','BACKGROUND') AND asset.mime_type NOT LIKE 'image/%' OR
    NEW.purpose='PDF_EXPORT' AND asset.mime_type<>'application/pdf' OR
    NEW.purpose IN ('PPTX_SOURCE','PPTX_EXPORT') AND (doc.kind<>'PRESENTATION' OR asset.mime_type<>'application/vnd.openxmlformats-officedocument.presentationml.presentation') THEN RAISE EXCEPTION 'Asset type does not match purpose'; END IF;
 NEW.storage_key=asset.storage_key;NEW.original_name=asset.original_name;NEW.mime_type=asset.mime_type;NEW.byte_size=asset.byte_size;NEW.sha256=asset.sha256;
 RETURN NEW;
END $$;
