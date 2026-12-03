SET search_path=labassist_student,public;
CREATE OR REPLACE FUNCTION fixed_kit_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE h workshop_handovers%ROWTYPE; item workshop_handover_items%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='workshop_handovers' THEN
  IF NEW.fixed_kit AND (NEW.issued_at IS NULL OR NOT EXISTS (SELECT 1 FROM accounts WHERE id=NEW.issued_by AND role='WORKSHOP_MANAGER' AND status='ACTIVE')) THEN
   RAISE EXCEPTION 'Fixed kit must be issued by an active workshop manager';
  END IF;
  IF TG_OP='UPDATE' AND NEW.fixed_kit IS DISTINCT FROM OLD.fixed_kit THEN RAISE EXCEPTION 'Kit type is immutable'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='DELETE' THEN item:=OLD; ELSE item:=NEW; END IF;
 SELECT * INTO h FROM workshop_handovers WHERE id=item.handover_id;
 IF h.fixed_kit THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Fixed kit history cannot be deleted'; END IF;
  IF TG_OP='UPDATE' AND (NEW.handover_id<>OLD.handover_id OR NEW.name<>OLD.name OR NEW.quantity<>OLD.quantity OR OLD.returned_at IS NOT NULL AND ROW(NEW.returned_at,NEW.returned_by,NEW.returned_good) IS DISTINCT FROM ROW(OLD.returned_at,OLD.returned_by,OLD.returned_good)) THEN RAISE EXCEPTION 'Fixed kit identity and return history are immutable'; END IF;
  IF item.name NOT IN ('Multimeter','Hot Glue Gun','Wire Cutter') OR item.quantity<>1 OR item.returned_damaged<>0 OR item.missing<>0 OR (item.returned_at IS NULL AND item.returned_good<>0) OR (item.returned_at IS NOT NULL AND (item.returned_good<>1 OR NOT EXISTS(SELECT 1 FROM accounts WHERE id=item.returned_by AND role='WORKSHOP_MANAGER' AND status='ACTIVE'))) THEN RAISE EXCEPTION 'Invalid fixed kit item or return'; END IF;
 END IF;
 RETURN item;
END $$;
CREATE OR REPLACE FUNCTION fixed_kit_complete() RETURNS trigger LANGUAGE plpgsql SET search_path=labassist_student,pg_temp AS $$
DECLARE handover UUID; count_items INT;
BEGIN
 IF TG_TABLE_NAME='workshop_handovers' THEN handover:=NEW.id; ELSE handover:=NEW.handover_id; END IF;
 IF EXISTS(SELECT 1 FROM workshop_handovers WHERE id=handover AND fixed_kit) THEN
  SELECT count(*) INTO count_items FROM workshop_handover_items WHERE handover_id=handover AND name IN ('Multimeter','Hot Glue Gun','Wire Cutter');
  IF count_items<>3 THEN RAISE EXCEPTION 'A fixed kit must contain exactly three equipment items'; END IF;
 END IF;
 RETURN NULL;
END $$;
