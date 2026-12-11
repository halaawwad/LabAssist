import { Database } from "../../src/database/database.service";
import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import * as sources from "../../src/generated-catalog/technical-sources";
import * as ai from "../../src/suggest/aiEngine";
import { engineering } from "../helpers/component-extraction";
import { syntheticEvidence, syntheticGeometry, syntheticProvider } from "../helpers/synthetic-component";

it("persists grounded component metadata for reuse by another student",async()=>{
 if (!process.env.DATABASE_URL?.includes("_test")) throw new Error("Disposable database required");
 const db=new Database(); await db.$connect(); const old=process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY="test-only";
 // Self-contained: do not depend on another spec having created the category first.
 await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'sensors','Sensors','Sensors',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
 try {
  const model = `TEST${Date.now()}`;
  // Consistent documented evidence: the datasheet, a page documenting SIG and two images of the same board.
  const documents=[{url:"https://maker.example/product.pdf",title:"Manufacturer datasheet",format:"PDF" as const,data:"JVBERi0xLjQ="}];
  const {evidence,images}=syntheticEvidence(`Maker ${model}`,documents);
  const discover=jest.spyOn(sources,"findEvidence").mockResolvedValue(evidence);
  const raw={name:`Maker ${model}`,whatItIs:"A small electronic sensor module used for environmental measurements.",typicalPins:[],voltage:"Unknown",typicalUse:"Used in student projects to measure environmental conditions.",projectFit:"This module can provide measurements in a suitable project.",safetyNotes:["Check the manufacturer documentation before connecting."],partSpec:{category:"Sensors",boardSizeMm:null,operatingVoltage:null,pins:[],physical:{modelType:"sensor",shape:"box",dimensionsMm:{width:20,depth:20,height:5},color:"#112233",material:"unknown",connectors:[],features:[]}},exactIdentity:{manufacturer:"Maker",model,variant:"Unknown",imageMatches:true},visualEvidence:[{sourceIndex:1,category:"product-photo",relevance:"exact"}],technicalDetails:[{label:"Principle",value:"Optical sensing",sourceIndex:0}],engineering:engineering()};
  // Two pin-mapping readings corroborate SIG; the visual review cannot complete, so a labelled approximate model is published.
  Object.assign(raw,syntheticGeometry(documents.length));
  const provider=syntheticProvider(raw.name,images,raw,documents);jest.spyOn(ai,"createAiClient").mockReturnValue({models:{generateContent:provider.generateContent}} as any);
  const service=new GeneratedCatalogService(db); const actor={id:"00000000-0000-4000-8000-000000000001",role:Role.STUDENT} as any;
  const first=await service.resolve(actor,raw.name);const second=await service.resolve({...actor,id:"00000000-0000-4000-8000-000000000002"},raw.name);
  expect(first.key).toBe(second.key);expect(second.generated).toBe(false);expect(discover).toHaveBeenCalledTimes(1);expect(provider.stages.extraction).toBe(1);expect(provider.stages.mapping).toBe(2);
  const rows=await db.$queryRaw<any[]>`SELECT m.definition, (SELECT count(*)::int FROM labassist_student.catalog_documents d WHERE d.part_key=p.key) docs FROM labassist_student.catalog_parts p JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version WHERE p.key=${first.key}`;
  // The datasheet and the product page that documents SIG.
  expect(rows[0].docs).toBe(evidence.documents.length+evidence.pages.length);expect(rows[0].definition).toMatchObject({approximateModel:true, exactIdentity:{model},sources:{documents:[{url:evidence.documents[0]!.url,format:"PDF"},{url:evidence.pages[0]!.url,format:"Web"}],image:null}});
  // The review could not complete: no photograph is presented as the product's own image.
 } finally {process.env.GEMINI_API_KEY=old;jest.restoreAllMocks();await db.$disconnect();}
});
