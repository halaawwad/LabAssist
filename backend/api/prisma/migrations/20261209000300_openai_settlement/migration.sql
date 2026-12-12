ALTER TABLE labassist_student.component_openai_requests ADD COLUMN settled_microusd bigint CHECK (settled_microusd >= 0);
ALTER TABLE labassist_student.component_openai_count_claims ADD COLUMN input_tokens bigint CHECK (input_tokens >= 0);
ALTER TABLE labassist_student.component_openai_count_claims ADD COLUMN completed_at timestamptz;
