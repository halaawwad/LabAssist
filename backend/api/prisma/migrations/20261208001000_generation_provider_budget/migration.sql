ALTER TABLE labassist_student.component_generation_jobs
  ADD COLUMN provider_requests integer NOT NULL DEFAULT 0 CHECK (provider_requests BETWEEN 0 AND 15),
  ADD COLUMN provider_operations jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN provider_not_before timestamptz,
  ADD COLUMN checkpoint jsonb;
