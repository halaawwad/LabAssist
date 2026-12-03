const {apply}=require('../tools/shared-data.cjs');
const data=require('./20261203143000_workspace_sync.json');
exports.apply=async client=>{if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const error=Error('Enable development shared data');error.code='SHARED_DATA_PENDING';throw error;}await apply(client,data,true,true);};
