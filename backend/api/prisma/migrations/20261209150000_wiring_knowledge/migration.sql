CREATE TABLE labassist_student.wiring_knowledge_releases (
 version text PRIMARY KEY,
 checksum text NOT NULL CHECK (length(checksum)=64),
 payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object' AND payload->>'version'=version),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION labassist_student.protect_wiring_knowledge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Knowledge releases are immutable; seed a reviewed new version'; END;
$$;
CREATE TRIGGER wiring_knowledge_immutable BEFORE UPDATE OR DELETE ON labassist_student.wiring_knowledge_releases FOR EACH ROW EXECUTE FUNCTION labassist_student.protect_wiring_knowledge();
REVOKE ALL ON labassist_student.wiring_knowledge_releases FROM PUBLIC;
