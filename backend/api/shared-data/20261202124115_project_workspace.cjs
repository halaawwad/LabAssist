const {apply}=require('../tools/shared-data.cjs');
const data=require('./20261202124115_project_workspace.json');
exports.apply=async client=>{if(process.env.SHARED_PROJECT_DATA!=="true"||process.env.NODE_ENV==="production"){const error=Error("Enable SHARED_PROJECT_DATA only for development data.");error.code="SHARED_DATA_PENDING";throw error;}await apply(client,data,true,true);};
