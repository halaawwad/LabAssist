ALTER TABLE labassist_student.component_generation_jobs ADD COLUMN execution_count integer NOT NULL DEFAULT 0 CHECK(execution_count BETWEEN 0 AND 2);
