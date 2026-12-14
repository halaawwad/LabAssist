CREATE TABLE labassist_student.learning_mentor_circuit_contexts (
 message_id uuid PRIMARY KEY REFERENCES labassist_student.learning_mentor_messages(id) ON DELETE CASCADE,
 revision_key text NOT NULL CHECK (revision_key ~ '^[a-f0-9]{64}$'),
 input_data jsonb NOT NULL CHECK (jsonb_typeof(input_data)='object'),
 input_conditions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(input_conditions)='object'),
 input_checksum text NOT NULL CHECK (input_checksum ~ '^[a-f0-9]{64}$'),
 review jsonb NOT NULL CHECK (jsonb_typeof(review)='object'),
 snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE labassist_student.learning_mentor_circuit_contexts IS 'Immutable wiring snapshot attached explicitly to a mentor message; inherits conversation access. Never mutates circuit documents or versions.';
CREATE FUNCTION labassist_student.guard_mentor_circuit_context_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Mentor circuit snapshots are immutable'; END $$;
CREATE TRIGGER mentor_circuit_snapshot_immutable BEFORE UPDATE ON labassist_student.learning_mentor_circuit_contexts FOR EACH ROW EXECUTE FUNCTION labassist_student.guard_mentor_circuit_context_update();
