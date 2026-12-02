SET search_path=labassist_student,public;

-- The existing floor artwork uses these 28 hotspot positions. Never overwrite
-- a table or an allocation already present in a shared database.
WITH layout(id,shape,capacity,cx,cy,w,h) AS (VALUES
 ('R1','RECT',1,325,117,140,70),('R2','RECT',1,527,117,140,70),('R3','RECT',1,728,117,140,70),('R4','RECT',1,929,117,140,70),('R5','RECT',1,1131,117,140,70),
 ('R6','RECT',1,114,169,70,140),('R7','RECT',1,114,315,70,140),('R8','RECT',1,114,461,70,140),('R9','RECT',1,114,607,70,140),
 ('R10','RECT',1,486,303,70,140),('R11','RECT',1,591,268,140,70),('R12','RECT',1,731,268,140,70),('R13','RECT',1,871,268,140,70),
 ('R14','RECT',1,591,338,140,70),('R15','RECT',1,731,338,140,70),('R16','RECT',1,871,338,140,70),('R17','RECT',1,976,303,70,140),
 ('R18','RECT',1,486,555,70,140),('R19','RECT',1,591,520,140,70),('R20','RECT',1,731,520,140,70),('R21','RECT',1,871,520,140,70),
 ('R22','RECT',1,591,590,140,70),('R23','RECT',1,731,590,140,70),('R24','RECT',1,871,590,140,70),('R25','RECT',1,976,555,70,140),
 ('C1','ROUND',2,305,781,122,122),('C2','ROUND',2,731,781,122,122),('C3','ROUND',2,1120,781,122,122)
)
INSERT INTO workshop_tables(id,shape,team_capacity,geometry)
SELECT id,shape,capacity,jsonb_build_object('cx',cx,'cy',cy,'w',w,'h',h) FROM layout
ON CONFLICT(id) DO NOTHING;
