CREATE TABLE labassist_student.component_openai_budgets (
  id text PRIMARY KEY,
  limit_microusd bigint NOT NULL CHECK (limit_microusd > 0),
  reserved_microusd bigint NOT NULL DEFAULT 0 CHECK (reserved_microusd >= 0)
);
CREATE TABLE labassist_student.component_openai_requests (
  budget_id text NOT NULL REFERENCES labassist_student.component_openai_budgets(id),
  identity_key text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('discovery','extraction','review')),
  reserved_microusd bigint NOT NULL CHECK (reserved_microusd > 0),
  state text NOT NULL DEFAULT 'RESERVED' CHECK (state IN ('RESERVED','COMPLETED')),
  usage jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (budget_id, identity_key, stage)
);
