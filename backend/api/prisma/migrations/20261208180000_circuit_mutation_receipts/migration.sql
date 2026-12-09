CREATE TABLE labassist_student.circuit_mutation_receipts (
 actor_id UUID NOT NULL REFERENCES labassist_student.accounts(id),
 request_key UUID NOT NULL,
 command_hash TEXT NOT NULL,
 result JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(actor_id,request_key)
);
REVOKE ALL ON labassist_student.circuit_mutation_receipts FROM PUBLIC;
