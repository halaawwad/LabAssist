import { Database } from "../../src/database/database.service";
import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import * as sources from "../../src/generated-catalog/technical-sources";
import * as ai from "../../src/suggest/aiEngine";
import { engineering, unwrapChecked } from "../helpers/component-extraction";

it("persists grounded component metadata for reuse by another student",async()=>{
 if (!process.env.DATABASE_URL?.includes("_test")) throw new Error("Disposable database required");
 const db=new Database(); await db.$connect(); const old=process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY="test-only";
 // Self-contained: do not depend on another spec having created the category first.
 await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'sensors','Sensors','Sensors',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
 try {
  const evidence={documents:[{url:"https://maker.example/product.pdf",title:"Manufacturer datasheet",format:"PDF" as const,data:"JVBERi0xLjQ="}],image:{url:"https://maker.example/product.png",mimeType:"image/png",data:"iVBORw0KGgo="}};
  const discover=jest.spyOn(sources,"findEvidence").mockResolvedValue(evidence);jest.spyOn(ai,"createAiClient").mockReturnValue({} as any);
  const model = `TEST${Date.now()}`;
  const raw={name:`Maker ${model}`,whatItIs:"A small electronic sensor module used for environmental measurements.",typicalPins:[],voltage:"Unknown",typicalUse:"Used in student projects to measure environmental conditions.",projectFit:"This module can provide measurements in a suitable project.",safetyNotes:["Check the manufacturer documentation before connecting."],partSpec:{category:"Sensors",boardSizeMm:null,operatingVoltage:null,pins:[],physical:{modelType:"sensor",shape:"box",dimensionsMm:{width:20,depth:20,height:5},color:"#112233",material:"unknown",connectors:[],features:[]}},exactIdentity:{manufacturer:"Maker",model,variant:"Unknown",imageMatches:true},visualEvidence:[{sourceIndex:1,category:"product-photo",relevance:"exact"}],technicalDetails:[{label:"Principle",value:"Optical sensing",sourceIndex:0}],engineering:engineering()};
  const generate=jest.spyOn(ai,"generateStructured").mockImplementation(async (_call,request:any)=>{const response={candidates:[{urlContextMetadata:{urlMetadata:[{urlRetrievalStatus:"URL_RETRIEVAL_STATUS_SUCCESS",retrievedUrl:evidence.documents[0].url}]}}]};if(request.validateResponse&&!request.validateResponse(response))throw new Error("Required source content could not be retrieved.");return unwrapChecked(request.validate(raw));});
  const service=new GeneratedCatalogService(db); const actor={id:"00000000-0000-4000-8000-000000000001",role:Role.STUDENT} as any;
  const first=await service.resolve(actor,raw.name);const second=await service.resolve({...actor,id:"00000000-0000-4000-8000-000000000002"},raw.name);
  expect(first.key).toBe(second.key);expect(second.generated).toBe(false);expect(discover).toHaveBeenCalledTimes(1);expect(generate).toHaveBeenCalledTimes(1);
  const rows=await db.$queryRaw<any[]>`SELECT m.definition, (SELECT count(*)::int FROM labassist_student.catalog_documents d WHERE d.part_key=p.key) docs FROM labassist_student.catalog_parts p JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version WHERE p.key=${first.key}`;
  expect(rows[0].docs).toBe(1);expect(rows[0].definition).toMatchObject({approximateModel:true, exactIdentity:{model},sources:{image:evidence.image.url},technicalDetails:[{status:"UNVERIFIED",sourceUrl:evidence.documents[0].url}]});
 } finally {process.env.GEMINI_API_KEY=old;jest.restoreAllMocks();await db.$disconnect();}
});
