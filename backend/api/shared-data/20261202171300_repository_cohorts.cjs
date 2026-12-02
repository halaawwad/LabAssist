const {restore}=require('../tools/repository-cohorts.cjs');
const data=require('./20261202171300_repository_cohorts.json');
exports.apply=async client=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const e=Error('Enable development shared project data');e.code='SHARED_DATA_PENDING';throw e;}
 await restore(client,data);
};
