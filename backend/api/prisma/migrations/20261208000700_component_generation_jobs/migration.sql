CREATE TABLE labassist_student.component_generation_jobs (
  id uuid PRIMARY KEY,
  identity_key text NOT NULL,
  requested_name text NOT NULL,
  evidence_snapshot_id text,
  requested_by uuid NOT NULL,
  state text NOT NULL CHECK(state IN ('QUEUED','RUNNING','COMPLETED','FAILED')),
  stage text NOT NULL,
  result_key text,
  generated boolean,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  worker_token uuid
);
CREATE UNIQUE INDEX component_generation_one_active ON labassist_student.component_generation_jobs(identity_key) WHERE state IN ('QUEUED','RUNNING');
CREATE TABLE labassist_student.component_generation_job_requesters (
  job_id uuid NOT NULL REFERENCES labassist_student.component_generation_jobs(id),
  account_id uuid NOT NULL,
  PRIMARY KEY(job_id, account_id)
);
REVOKE ALL ON labassist_student.component_generation_jobs, labassist_student.component_generation_job_requesters FROM PUBLIC;
