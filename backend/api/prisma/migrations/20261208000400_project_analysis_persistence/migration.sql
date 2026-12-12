CREATE TABLE labassist_student.project_ai_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES labassist_student.projects(id),
  created_by uuid NOT NULL REFERENCES labassist_student.accounts(id),
  title text NOT NULL,
  original_description text NOT NULL,
  original_snapshot jsonb NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_ai_analyses_project_created_idx ON labassist_student.project_ai_analyses(project_id, created_at DESC);
CREATE TABLE labassist_student.project_ai_analysis_drafts (
  project_id uuid NOT NULL REFERENCES labassist_student.projects(id),
  student_id uuid NOT NULL REFERENCES labassist_student.accounts(id),
  description text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id, student_id)
);
REVOKE ALL ON labassist_student.project_ai_analyses, labassist_student.project_ai_analysis_drafts FROM PUBLIC;
