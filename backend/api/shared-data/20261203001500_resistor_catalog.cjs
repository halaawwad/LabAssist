const data = require('./20261203001500_resistor_catalog.json');
exports.apply = async db => {
  if (process.env.SHARED_PROJECT_DATA !== 'true' || process.env.NODE_ENV === 'production') {
    const error=Error('Enable development shared project data'); error.code='SHARED_DATA_PENDING'; throw error;
  }
  for (const part of data.parts) {
    await db.query("INSERT INTO labassist_student.catalog_models(id,version,name,definition,render_units,sealed) VALUES($1,1,$2,$3::jsonb,'MODEL_UNITS',false) ON CONFLICT DO NOTHING", [part.model,part.definition.name,JSON.stringify(part.definition)]);
    const model=await db.query('SELECT definition=$2::jsonb AS matches,sealed FROM labassist_student.catalog_models WHERE id=$1 AND version=1',[part.model,JSON.stringify(part.definition)]);
    if (!model.rows[0]?.matches) throw Error('Conflicting resistor model: '+part.model);
    if (!model.rows[0].sealed) for (const [index,pin] of part.definition.pins.entries()) {
      await db.query("INSERT INTO labassist_student.catalog_pins(model_id,model_version,pin_index,name,kind,direction,connector,voltage,functions) VALUES($1,1,$2,$3,'passive','io','solder',NULL,'Passive terminal; resistance is configured on the placed component.') ON CONFLICT DO NOTHING", [part.model,index,pin.name]);
    }
    await db.query('UPDATE labassist_student.catalog_models SET sealed=true WHERE id=$1 AND version=1 AND NOT sealed',[part.model]);
    await db.query("INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description,active) VALUES($1,$2,1,'parts',$3,$4,'Existing lab resistor definition. Resistance is a configurable electrical specification.',true) ON CONFLICT DO NOTHING",[part.key,part.model,part.definition.name,part.name_ar]);
    const saved=await db.query('SELECT model_id FROM labassist_student.catalog_parts WHERE key=$1',[part.key]);
    if (saved.rows[0]?.model_id !== part.model) throw Error('Conflicting resistor part: '+part.key);
  }
};
