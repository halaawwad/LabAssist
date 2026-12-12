// User-requested display names only; credentials and immutable submissions are unchanged.
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const e=Error('Development shared data required');e.code='SHARED_DATA_PENDING';throw e;}
 await db.query("UPDATE labassist_student.accounts SET full_name=CASE university_number WHEN '12217844' THEN 'Noor Owaissi' WHEN '12217669' THEN 'Hala Awwad' END,updated_at=now() WHERE (id='384cd7ee-25cf-469f-97e8-27e56c7f5c04' AND university_number='12217844' AND full_name<>'Noor Owaissi') OR (id='17f02c3a-685f-4f46-8e94-fa438c3e4ba0' AND university_number='12217669' AND full_name<>'Hala Awwad')");
};
