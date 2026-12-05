ALTER TABLE labassist_student.project_bom_items
  ADD COLUMN preferred_shop text CHECK (preferred_shop IN ('TECHNOLAB','PIC_INDUSTRIAL')),
  ADD COLUMN preferred_variant_id uuid REFERENCES labassist_student.catalog_part_variants(id),
  ADD COLUMN reference_price_observed_at timestamptz,
  ADD COLUMN reference_price_url text;
