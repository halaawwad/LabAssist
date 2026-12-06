-- Saved ideas are removable without deleting immutable report versions or files.
ALTER TABLE labassist_student.report_saved_drafts
 ADD COLUMN deleted_at timestamptz,
 ADD COLUMN deleted_by uuid REFERENCES labassist_student.accounts(id);
-- Consent pins an immutable uploaded design independently of the current working draft.
ALTER TABLE labassist_student.project_template_permissions
 ADD COLUMN shared_import_id uuid REFERENCES labassist_student.report_imports(id);
UPDATE labassist_student.project_template_permissions permission SET shared_import_id=(
 SELECT i.id FROM labassist_student.report_imports i
 JOIN labassist_student.report_versions v ON v.content->>'importedSourceId'=i.id::text
 JOIN labassist_student.report_documents d ON d.id=v.document_id AND d.kind='PRESENTATION'
 WHERE i.project_id=permission.project_id AND d.project_id=permission.project_id
 AND i.kind='PRESENTATION' AND i.mime_type='application/vnd.openxmlformats-officedocument.presentationml.presentation'
 AND v.created_at<=permission.updated_at
 ORDER BY v.created_at DESC,v.version_number DESC LIMIT 1
) WHERE permission.allowed;
