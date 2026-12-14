CREATE TABLE IF NOT EXISTS labassist_wiring_rag.acquisition_grants(
 scope text PRIMARY KEY, approval jsonb NOT NULL, checksum text NOT NULL,
 cap_micro_usd bigint NOT NULL CHECK(cap_micro_usd BETWEEN 1 AND 1000000),
 max_requests integer NOT NULL CHECK(max_requests BETWEEN 1 AND 120),
 max_tokens bigint NOT NULL CHECK(max_tokens BETWEEN 1 AND 960000),
 requests integer NOT NULL DEFAULT 0, reserved_tokens bigint NOT NULL DEFAULT 0,
 reserved_micro_usd bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE OR REPLACE FUNCTION labassist_wiring_rag.reserve_acquisition(p_scope text,p_tokens bigint,p_micro bigint)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE g labassist_wiring_rag.acquisition_grants%ROWTYPE;
BEGIN
 SELECT * INTO g FROM labassist_wiring_rag.acquisition_grants WHERE scope=p_scope FOR UPDATE;
 IF NOT FOUND OR g.approval->>'status'<>'approved_explicitly_2026-12-11_after_reconfirmation' THEN RAISE EXCEPTION 'No approved acquisition grant'; END IF;
 IF p_tokens<1 OR p_tokens>6000 OR p_micro<CEIL(p_tokens*0.4+1600*1.6) THEN RAISE EXCEPTION 'Invalid acquisition reservation'; END IF;
 IF g.requests+1>g.max_requests OR g.reserved_tokens+p_tokens+1600>g.max_tokens OR g.reserved_micro_usd+p_micro>g.cap_micro_usd THEN RAISE EXCEPTION 'Acquisition budget exhausted'; END IF;
 UPDATE labassist_wiring_rag.acquisition_grants SET requests=requests+1,reserved_tokens=reserved_tokens+p_tokens+1600,reserved_micro_usd=reserved_micro_usd+p_micro WHERE scope=p_scope;
 RETURN true;
END $$;
