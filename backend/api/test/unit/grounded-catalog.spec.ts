import { GeneratedCatalogService } from "../../src/generated-catalog/generated-catalog.service";
import { Role } from "../../src/common/security/identity";
import * as sources from "../../src/generated-catalog/technical-sources";
import * as ai from "../../src/suggest/aiEngine";
import * as pdf from "../../src/generated-catalog/pdf-evidence";
import { engineering, unwrapChecked } from "../helpers/component-extraction";
import { createHash } from 'node:crypto';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
import * as review from '../../src/generated-catalog/visual-review';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const oldEvidenceDirectory=process.env.COMPONENT_EVIDENCE_DIRECTORY;
beforeEach(()=>{process.env.COMPONENT_EVIDENCE_DIRECTORY=mkdtempSync(join(tmpdir(),'grounded-tests-'));});
afterEach(()=>{if(oldEvidenceDirectory===undefined)delete process.env.COMPONENT_EVIDENCE_DIRECTORY;else process.env.COMPONENT_EVIDENCE_DIRECTORY=oldEvidenceDirectory;});

it("passes source URLs and actual image bytes but does not publish unsupported terminal mappings",async()=>{
 const original=process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY="test-only";
 try {
  const imageData='iVBORw0KGgo=';
  const evidence={documents:[{url:"https://maker.example/product",title:"maker.example",format:"PDF" as const,data:"JVBERi0xLjQ="}],image:{url:"https://maker.example/product.png",mimeType:"image/png",data:imageData,sha256:createHash('sha256').update(imageData,'base64').digest('hex')}};
  const find=jest.spyOn(sources,"findEvidence").mockResolvedValue(evidence);jest.spyOn(pdf,'extractPdfSections').mockResolvedValue([]);
  const raw={name:"Maker TEST123",whatItIs:"A small electronic sensor module used for environmental measurements.",typicalPins:[],voltage:"Unknown",typicalUse:"Used in student projects to measure environmental conditions.",projectFit:"This module can provide measurements in a suitable project.",safetyNotes:["Check the manufacturer documentation before connecting."],partSpec:{category:"Sensors",boardSizeMm:null,operatingVoltage:null,pins:[],physical:{modelType:"sensor",shape:"box",dimensionsMm:{width:20,depth:20,height:5},color:"#112233",material:"unknown",connectors:[],features:[]}},exactIdentity:{manufacturer:"Maker",model:"TEST123",variant:"Unknown",imageMatches:true},technicalDetails:[{label:"Principle",value:"Optical sensing",sourceIndex:0}],engineering:engineering()};
  const compact=structuredClone(require('../fixtures/compact-rich-geometry.json'));compact.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3,count:3,step:[3,0,0]},{builder:'femaleHeader',part:4}];
  const generate=jest.fn().mockResolvedValue({text:JSON.stringify(compact),candidates:[{finishReason:'STOP'}]});jest.spyOn(ai,'createAiClient').mockReturnValue({models:{generateContent:generate}} as any);
  jest.spyOn(renderer,'renderCandidate').mockResolvedValue({top:imageData,bottom:imageData,front:imageData,rear:imageData,left:imageData,right:imageData,perspective:imageData});
  jest.spyOn(renderer,'validateLabCandidate').mockResolvedValue({terminalCount:1,rotations:4,serialized:true} as any);
  jest.spyOn(review,'verifyVisualCandidate').mockResolvedValue({identity:'MATCH',shape:'ok',inventory:'ok',placement:'ok',connectors:'ok',materials:'ok',markings:'ok',uncertainty:'fixture',verdict:'PASS',issues:[],corrections:[]});
  let exists=false; const inserts:any[]=[];
  const tx={$executeRaw:jest.fn(async(strings:TemplateStringsArray,...args:any[])=>{const sql=strings.join("?");inserts.push({sql,args});if(sql.includes("INSERT INTO labassist_student.catalog_parts"))exists=true;return 1;}),$queryRaw:jest.fn(async(strings:TemplateStringsArray)=>{const sql=strings.join("?");return sql.includes("AS direct")&&exists?[{key:"generated-existing",name_en:"Maker TEST123",name_ar:"Maker TEST123",direct:true,model:"TEST123"}]:[];})};
  const db={$executeRaw:tx.$executeRaw,$transaction:async(run:any)=>run(tx)}; const service=new GeneratedCatalogService(db as any);
  const actor={id:"student",role:Role.STUDENT} as any;
  // Unsupported mappings are never published as wireable: the model is partially verified, no terminal enabled.
  await expect(service.resolve(actor,"Maker TEST123")).resolves.toMatchObject({generated:true});
  const inline=generate.mock.calls[0]![0].contents[0].parts.filter((part:any)=>part.inlineData).map((part:any)=>part.inlineData);
  expect(inline[0]).toEqual({mimeType:'application/pdf',data:evidence.documents[0].data});expect(inline[1].data).toBe(imageData);
  const model=JSON.parse(inserts.find(x=>x.sql.includes("INSERT INTO labassist_student.catalog_models")).args[3]);
  expect(model.verification).toBe('PARTIALLY_VERIFIED'); expect(model.engineering.terminals.some((t:any)=>t.wireable)).toBe(false);
  expect(find).toHaveBeenCalledTimes(1);
  // One extraction and the two independent pin-mapping readings.
  expect(generate).toHaveBeenCalledTimes(3);
 } finally {process.env.GEMINI_API_KEY=original;jest.restoreAllMocks();}
});

it("answers a generic name that is exactly a built-in lab part with that part, never with a generated variant", async () => {
  const original = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-only";
  try {
    const imageData='iVBORw0KGgo=';
    const evidence = { documents: [{ url: "https://maker.example/pump.pdf", title: "Maker pump datasheet", format: "PDF" as const, data: "JVBERi0xLjQ=" }], image: { url: "https://maker.example/pump.png", mimeType: "image/png", data:imageData,sha256:createHash('sha256').update(imageData,'base64').digest('hex') } };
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
      engineering: engineering(),
    };
    const compact=structuredClone(require('../fixtures/compact-rich-geometry.json'));
    compact.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3,count:3,step:[3,0,0]},{builder:'femaleHeader',part:4}];
    const generate = jest.spyOn(ai, "generateStructured").mockImplementation(async (_call, request: any) => unwrapChecked(request.validate(compact)));
    const tx = { $executeRaw: jest.fn(async () => 1), $queryRaw: jest.fn(async () => []) };
    const service = new GeneratedCatalogService({ $executeRaw:tx.$executeRaw,$transaction: async (run: any) => run(tx) } as any);
    const result = await service.resolve({ id: "student", role: Role.STUDENT } as any, "water pump");
    expect(result).toMatchObject({ generated: false });
    expect(String(result.key).startsWith('generated-')).toBe(false);
    // The generic name is refused before any provider request.
    expect(generate).not.toHaveBeenCalled();
  } finally {
    process.env.GEMINI_API_KEY = original;
    jest.restoreAllMocks();
  }
});

it("does not publish a generic request when source discovery is unavailable", async () => {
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
    const service = new GeneratedCatalogService({ $executeRaw:tx.$executeRaw,$transaction: async (run: any) => run(tx) } as any);
    await expect(service.resolve({ id: "student", role: Role.STUDENT } as any, "mystery actuator")).rejects.toThrow();
    expect(generate).not.toHaveBeenCalled();
    const model = inserts.find(row => row.sql.includes("INSERT INTO labassist_student.catalog_models"));
    expect(model).toBeUndefined();
  } finally {
    process.env.GEMINI_API_KEY = original;
    jest.restoreAllMocks();
  }
});
