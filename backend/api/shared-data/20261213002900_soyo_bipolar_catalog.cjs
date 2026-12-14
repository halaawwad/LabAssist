const data=require('./20261213002900_soyo_bipolar_catalog.json');
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const error=Error('Enable development shared project data');error.code='SHARED_DATA_PENDING';throw error;}
 await db.query("INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) VALUES('actuators','Actuators','مشغلات ومحركات',3) ON CONFLICT(id) DO NOTHING");
 for(const part of data.parts){
  const old=(await db.query('SELECT model_id,model_version FROM labassist_student.catalog_parts WHERE key=$1',[part.key])).rows[0];
  if(old){if(old.model_id!==part.model)throw Error('Catalog identity conflict: '+part.key);const existing=(await db.query('SELECT definition FROM labassist_student.catalog_models WHERE id=$1 AND version=1',[part.model])).rows[0];if(!require('node:util').isDeepStrictEqual(existing.definition.pins,part.definition.pins))throw Error('Existing approved terminal definition differs');continue;}
  const model=(await db.query('SELECT id FROM labassist_student.catalog_models WHERE id=$1 AND version=1',[part.model])).rows[0];
  if(!model){
   await db.query("INSERT INTO labassist_student.catalog_models(id,version,name,definition,render_units,sealed) VALUES($1,1,$2,$3::jsonb,'MODEL_UNITS',false)",[part.model,part.definition.name,JSON.stringify(part.definition)]);
   for(const [index,pin] of part.definition.pins.entries()) await db.query('INSERT INTO labassist_student.catalog_pins(model_id,model_version,pin_index,name,kind,direction,connector,voltage,physical_number,functions) VALUES($1,1,$2,$3,$4,$5,$6,$7,$8,$9)',[part.model,index,pin.name,pin.kind,pin.dir||'io',pin.connector||(pin.kind==='passive'?'solder':'header'),pin.voltage||null,pin.physicalNumber||null,pin.functions||pin.label||pin.name]);
   await db.query('UPDATE labassist_student.catalog_models SET sealed=true WHERE id=$1 AND version=1',[part.model]);
  }
  await db.query('INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,typical_supply_voltage,description,active) VALUES($1,$2,1,$3,$4,$5,$6,$7,true)',[part.key,part.model,part.category_id,part.name_en,part.name_ar,part.voltage,part.description]);
 }
};
