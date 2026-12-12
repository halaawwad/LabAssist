ALTER TABLE labassist_student.project_bom_items
  ADD COLUMN owned_quantity integer NOT NULL DEFAULT 0 CHECK (owned_quantity BETWEEN 0 AND 1000000);
