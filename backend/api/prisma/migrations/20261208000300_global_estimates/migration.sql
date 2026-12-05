CREATE TABLE labassist_student.catalog_global_estimates (
 identity_key text PRIMARY KEY,
 catalog_key text NOT NULL REFERENCES labassist_student.catalog_parts(key),
 variant_id uuid,
 FOREIGN KEY (variant_id, catalog_key) REFERENCES labassist_student.catalog_part_variants(id, part_key),
 low_ils numeric(14,2) NOT NULL CHECK (low_ils > 0),
 high_ils numeric(14,2) NOT NULL CHECK (high_ils >= low_ils),
 generated_at timestamptz NOT NULL DEFAULT now(),
 model text NOT NULL,
 CHECK ((variant_id IS NULL AND identity_key = 'catalog:' || catalog_key) OR
        (variant_id IS NOT NULL AND identity_key = 'variant:' || variant_id::text))
);
REVOKE ALL ON labassist_student.catalog_global_estimates FROM PUBLIC;
