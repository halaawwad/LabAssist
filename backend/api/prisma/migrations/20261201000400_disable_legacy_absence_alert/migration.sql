SET search_path=labassist_student,public;

-- The legacy threshold function broadcasts to project supervisors. Individual
-- supervisor assignments are not yet available, so it must not deliver alerts.
CREATE OR REPLACE FUNCTION check_repeated_absence(actor UUID,student UUID,term UUID) RETURNS UUID LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
BEGIN
 IF NOT data_manager(actor) THEN RAISE EXCEPTION 'Workshop manager required'; END IF;
 RAISE EXCEPTION 'Legacy project-wide absence alerts are disabled pending individual supervisor assignments';
END $$;
