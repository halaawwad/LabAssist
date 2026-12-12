CREATE TABLE labassist_student.component_openai_count_claims (
  budget_id text NOT NULL,
  identity_key text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('discovery','extraction','review')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (budget_id, identity_key, stage)
);
