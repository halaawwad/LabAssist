import { SuggestService } from "../../src/suggest/suggest.module";
import { Role } from "../../src/common/security/identity";
const actor = {id:"00000000-0000-4000-8000-000000000001",role:Role.STUDENT} as any;
const existing = {id:"a",title:"Project",description:"Build a fan",snapshot:{result:{parts:[],missing:[]},data:{},estimates:{}},createdAt:new Date()};
function service() {
 const tx = {$executeRaw:jest.fn(async()=>1),$queryRaw:jest.fn(async (strings:TemplateStringsArray) => { const sql=strings.join("?"); if(sql.includes("project_students"))return [{read_only:false}]; if(sql.includes("SELECT id,title"))return [existing]; throw Error("Unexpected write"); })};
 const db={$transaction:async (run:any)=>run(tx)}; return {service:new SuggestService(db as any),tx};
}
it("reuses the teammate's saved analysis without Gemini",async()=>{ const s=service();const analyze=jest.spyOn(s.service,"analyze");const row=await s.service.analyzeProject(actor,"00000000-0000-4000-8000-000000000002"," Build a fan ");expect(row.reused).toBe(true);expect(row.snapshot).toEqual(existing.snapshot);expect(analyze).not.toHaveBeenCalled(); });
it("leaves the previous result untouched when a new analysis fails",async()=>{const s=service();jest.spyOn(s.service,"analyze").mockRejectedValue(new Error("unavailable"));await expect(s.service.analyzeProject(actor,"00000000-0000-4000-8000-000000000002","Different idea")).rejects.toThrow("unavailable");expect(s.tx.$queryRaw).toHaveBeenCalledTimes(2);});
