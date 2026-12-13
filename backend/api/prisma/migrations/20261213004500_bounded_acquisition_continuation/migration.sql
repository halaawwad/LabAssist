-- Accept the separately authorized four-attempt continuation; existing grants/counters are never reset.
CREATE OR REPLACE FUNCTION labassist_wiring_rag.reserve_acquisition(p_scope text,p_tokens bigint,p_micro bigint)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE g labassist_wiring_rag.acquisition_grants%ROWTYPE;
BEGIN
 SELECT * INTO g FROM labassist_wiring_rag.acquisition_grants WHERE scope=p_scope FOR UPDATE;
 IF NOT FOUND OR g.approval->>'status' NOT IN ('approved_explicitly_2026-12-11_after_reconfirmation','approved_explicitly_2026-12-13_four_attempts_within_existing_cap') THEN RAISE EXCEPTION 'No approved acquisition grant'; END IF;
 IF p_tokens<1 OR p_tokens>6000 OR p_micro<CEIL(p_tokens*0.4+1600*1.6) THEN RAISE EXCEPTION 'Invalid acquisition reservation'; END IF;
 IF g.requests+1>g.max_requests OR g.reserved_tokens+p_tokens+1600>g.max_tokens OR g.reserved_micro_usd+p_micro>g.cap_micro_usd THEN RAISE EXCEPTION 'Acquisition budget exhausted'; END IF;
 UPDATE labassist_wiring_rag.acquisition_grants SET requests=requests+1,reserved_tokens=reserved_tokens+p_tokens+1600,reserved_micro_usd=reserved_micro_usd+p_micro WHERE scope=p_scope;
 RETURN true;
END $$;
