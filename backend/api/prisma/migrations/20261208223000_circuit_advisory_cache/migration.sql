CREATE TABLE labassist_student.circuit_advisory_cache (
 actor_id uuid NOT NULL REFERENCES labassist_student.accounts(id),
 cache_key text NOT NULL CHECK (length(cache_key)=64),
 lease_id uuid NOT NULL,
 leased_until timestamptz NOT NULL,
 result jsonb,
 expires_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(actor_id,cache_key)
);
CREATE INDEX circuit_advisory_cache_expiry ON labassist_student.circuit_advisory_cache(expires_at);
REVOKE ALL ON labassist_student.circuit_advisory_cache FROM PUBLIC;
