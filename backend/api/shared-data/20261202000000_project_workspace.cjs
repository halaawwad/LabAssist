const {apply}=require('../tools/shared-data.cjs');
const data=require('./20261202000000_project_workspace.json');
exports.apply=async client=>{
 if(process.env.SHARED_PROJECT_DATA!=="true"||process.env.NODE_ENV==="production"){
   const error=Error("Project demonstration data requires SHARED_PROJECT_DATA=true in a development environment.");error.code="SHARED_DATA_PENDING";throw error;
 }
 await apply(client,data,true,true);
};
