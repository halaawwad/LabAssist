BEGIN;
ALTER TABLE labassist_student.project_ai_analyses ADD COLUMN active boolean NOT NULL DEFAULT true;
WITH ranked AS (SELECT id, row_number() OVER (PARTITION BY project_id ORDER BY updated_at DESC, created_at DESC, id DESC) AS position FROM labassist_student.project_ai_analyses)
UPDATE labassist_student.project_ai_analyses a SET active=false FROM ranked r WHERE a.id=r.id AND r.position>1;
CREATE UNIQUE INDEX project_ai_analyses_one_active ON labassist_student.project_ai_analyses(project_id) WHERE active;
CREATE TABLE labassist_student.project_analysis_missing_estimates (
 identity_key text PRIMARY KEY, low_ils numeric(14,2) NOT NULL CHECK(low_ils>0), high_ils numeric(14,2) NOT NULL CHECK(high_ils>=low_ils), generated_at timestamptz NOT NULL DEFAULT now(), model text NOT NULL
);
REVOKE ALL ON labassist_student.project_analysis_missing_estimates FROM PUBLIC;
COMMIT;
