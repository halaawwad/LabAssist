import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import * as sources from "../../src/generated-catalog/technical-sources";
import * as ai from "../../src/suggest/aiEngine";

it("passes source URLs and actual image bytes, persists claims, and reuses the result",async()=>{
 const original=process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY="test-only";
 try {
  const evidence={documents:[{url:"https://maker.example/product",title:"maker.example",format:"PDF" as const,data:"JVBERi0xLjQ="}],image:{url:"https://maker.example/product.png",mimeType:"image/png",data:"iVBORw0KGgo="}};
  const find=jest.spyOn(sources,"findEvidence").mockResolvedValue(evidence); jest.spyOn(ai,"createAiClient").mockReturnValue({} as any);
  const raw={name:"Maker TEST123",whatItIs:"A small electronic sensor module used for environmental measurements.",typicalPins:[],voltage:"Unknown",typicalUse:"Used in student projects to measure environmental conditions.",projectFit:"This module can provide measurements in a suitable project.",safetyNotes:["Check the manufacturer documentation before connecting."],partSpec:{category:"Sensors",boardSizeMm:null,operatingVoltage:null,pins:[],physical:{modelType:"sensor",shape:"box",dimensionsMm:{width:20,depth:20,height:5},color:"#112233",material:"unknown",connectors:[],features:[]}},exactIdentity:{manufacturer:"Maker",model:"TEST123",variant:"Unknown",imageMatches:true},technicalDetails:[{label:"Principle",value:"Optical sensing",sourceIndex:0}]};
  const generate=jest.spyOn(ai,"generateStructured").mockImplementation(async (_call,request:any)=>{
    expect(request.tools).toBeUndefined();
    expect(request.contents[0].parts[1].inlineData).toEqual({mimeType:"application/pdf",data:evidence.documents[0].data});
    expect(request.contents[0].parts[2].inlineData.data).toBe(evidence.image.data);
    return request.validate(raw);
  });
  let exists=false; const inserts:any[]=[];
  const tx={$executeRaw:jest.fn(async(strings:TemplateStringsArray,...args:any[])=>{const sql=strings.join("?");inserts.push({sql,args});if(sql.includes("INSERT INTO labassist_student.catalog_parts"))exists=true;return 1;}),$queryRaw:jest.fn(async(strings:TemplateStringsArray)=>strings.join("?").includes("catalog_documents")?[]:exists?[{key:"generated-existing"}]:[])};
  const db={$transaction:async(run:any)=>run(tx)}; const service=new GeneratedCatalogService(db as any);
  const actor={id:"student",role:Role.STUDENT} as any;
  const first=await service.resolve(actor,"Maker TEST123"); expect(first.generated).toBe(true);
  const model=inserts.find(x=>x.sql.includes("INSERT INTO labassist_student.catalog_models")); const definition=JSON.parse(model.args[2]);
  expect(definition.technicalDetails[0]).toMatchObject({value:"Optical sensing",status:"UNVERIFIED",sourceUrl:evidence.documents[0].url});
  expect(inserts.some(x=>x.sql.includes("INSERT INTO labassist_student.catalog_documents"))).toBe(true);
  const again=await service.resolve({...actor,id:"another"},"Maker TEST123");expect(again.generated).toBe(false);expect(find).toHaveBeenCalledTimes(1);expect(generate).toHaveBeenCalledTimes(1);
 } finally {process.env.GEMINI_API_KEY=original;jest.restoreAllMocks();}
});

it("resolves a generic recommendation by canonicalizing the sourced variant", async () => {
  const original = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-only";
  try {
    const evidence = { documents: [{ url: "https://maker.example/pump.pdf", title: "Maker pump datasheet", format: "PDF" as const, data: "JVBERi0xLjQ=" }], image: { url: "https://maker.example/pump.png", mimeType: "image/png", data: "iVBORw0KGgo=" } };
    jest.spyOn(sources, "findEvidence").mockResolvedValue(evidence);
    const raw = {
      name: "water pump",
      whatItIs: "A small water pump for moving liquid in an irrigation system.",
      typicalPins: [], voltage: "12 V", typicalUse: "Used in student irrigation projects to move water.",
      projectFit: "This pump can provide irrigation flow for the described project.",
      safetyNotes: ["Verify the supply voltage before connecting the pump."],
      partSpec: { category: "Actuators", boardSizeMm: { width: 40, depth: 40 }, operatingVoltage: { min: 12, max: 12 }, pins: [], physical: { modelType: "pump", shape: "cylinder", dimensionsMm: { width: 40, depth: 40, height: 60 }, color: "#223344", material: "plastic", connectors: [{ type: "wire lead", location: "rear" }], features: [] } },
      exactIdentity: { manufacturer: "Generic", model: "water pump", variant: "unverified", imageMatches: false },
      technicalDetails: [{ label: "Operating voltage", value: "12 V", sourceIndex: 0 }],
    };
    const generate = jest.spyOn(ai, "generateStructured").mockImplementation(async (_call, request: any) => request.validate(raw));
    const tx = { $executeRaw: jest.fn(async () => 1), $queryRaw: jest.fn(async () => []) };
    const service = new GeneratedCatalogService({ $transaction: async (run: any) => run(tx) } as any);
    const result = await service.resolve({ id: "student", role: Role.STUDENT } as any, "water pump");
    expect(result.generated).toBe(true);
    expect(result.key).toMatch(/^generated-/);
    expect(generate).toHaveBeenCalledTimes(1);
  } finally {
    process.env.GEMINI_API_KEY = original;
    jest.restoreAllMocks();
  }
});

it("keeps a generic request usable when free source discovery is unavailable", async () => {
  const original = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-only";
  try {
    jest.spyOn(sources, "findEvidence").mockRejectedValue(new Error("grounding unavailable"));
    const generate = jest.spyOn(ai, "generateStructured");
    const inserts: any[] = [];
    const tx = {
      $executeRaw: jest.fn(async (strings: TemplateStringsArray, ...args: any[]) => { inserts.push({ sql: strings.join("?"), args }); return 1; }),
      $queryRaw: jest.fn(async () => []),
    };
    const service = new GeneratedCatalogService({ $transaction: async (run: any) => run(tx) } as any);
    const result = await service.resolve({ id: "student", role: Role.STUDENT } as any, "mystery actuator");
    expect(result.generated).toBe(true);
    expect(generate).not.toHaveBeenCalled();
    const model = inserts.find(row => row.sql.includes("INSERT INTO labassist_student.catalog_models"));
    const definition = JSON.parse(model.args[2]);
    expect(definition.approximateModel).toBe(true);
    expect(definition.sources).toMatchObject({ documents: [], image: null, status: "UNVERIFIED" });
    expect(definition.pins).toEqual([]);
  } finally {
    process.env.GEMINI_API_KEY = original;
    jest.restoreAllMocks();
  }
});
