-- Pin-mapping readings and bounded correction reviews are separate, individually reserved OpenAI operations.
ALTER TABLE labassist_student.component_openai_requests DROP CONSTRAINT component_openai_requests_stage_check;
ALTER TABLE labassist_student.component_openai_requests ADD CONSTRAINT component_openai_requests_stage_check
  CHECK (stage IN ('discovery','extraction','review','pin-mapping-a','pin-mapping-b','review-2','review-3'));
ALTER TABLE labassist_student.component_openai_count_claims DROP CONSTRAINT component_openai_count_claims_stage_check;
ALTER TABLE labassist_student.component_openai_count_claims ADD CONSTRAINT component_openai_count_claims_stage_check
  CHECK (stage IN ('discovery','extraction','review','pin-mapping-a','pin-mapping-b','review-2','review-3'));
