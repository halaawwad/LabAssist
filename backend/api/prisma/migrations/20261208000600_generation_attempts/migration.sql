CREATE TABLE labassist_student.component_generation_attempts (
 id uuid PRIMARY KEY, requested_name text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz, outcome text NOT NULL DEFAULT 'STARTED', stage text NOT NULL,
 diagnostics jsonb NOT NULL DEFAULT '{}'::jsonb
);
REVOKE ALL ON labassist_student.component_generation_attempts FROM PUBLIC;
