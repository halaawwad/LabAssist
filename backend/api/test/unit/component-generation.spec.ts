import { GeneratedCatalogService, isSpecificRequest, modelMatchesRequest } from "../../src/generated-catalog/generated-catalog.service";
import { validateEngineeringModel, GEOMETRY_CONTRACT_VERSION, type SourceEntry } from "../../src/generated-catalog/engineering-model";
import { Role } from "../../src/common/security/identity";
import * as sources from "../../src/generated-catalog/technical-sources";
import * as ai from "../../src/suggest/aiEngine";
import * as pdf from "../../src/generated-catalog/pdf-evidence";
import { ApiError } from "@google/genai";
import { documentedTerminals, engineering, extraction, geminiResponse, terminal } from "../helpers/component-extraction";
import { createHash } from 'node:crypto';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
import * as review from '../../src/generated-catalog/visual-review';

const SOURCES: SourceEntry[] = [
  { index: 0, url: "https://maker.example/test123.pdf", title: "Datasheet", kind: "pdf", tier: "manufacturer" },
  { index: 1, url: "https://maker.example/test123", title: "Product page", kind: "html", tier: "manufacturer" },
  { index: 2, url: "https://maker.example/test123.png", title: "Image", kind: "image", tier: "manufacturer" },
];
const ctx = { sources: SOURCES, canonicalName: "Maker TEST123", manufacturer: "Maker", modelNumber: "TEST123" };

describe("engineering geometry and pin contract", () => {
  it("does not mistake a voltage rating for an exact manufacturer model", () => {
    expect(isSpecificRequest("12V water pump")).toBe(false);
    expect(isSpecificRequest("Maker XYZ123-AB")).toBe(true);
  });
  it("matches a documented full variant without accepting a different variant", () => {
    expect(modelMatchesRequest("Maker XYZ123-AB", "XYZ123", "XYZ123-AB")).toBe(true);
    expect(modelMatchesRequest("Maker XYZ123-AB", "XYZ123", "XYZ123-CD")).toBe(false);
    expect(modelMatchesRequest("Maker XYZ123-AB", "XYZ123", "unknown")).toBe(false);
  });
  it("retains a radial blade count without fabricating a linear pitch", () => {
    const raw = engineering();
    (raw as any).features = [{ id: "rotor", kind: "fan-blade", shape: "cylinder", sizeMm: { width: 18, height: 2, depth: 18 }, positionMm: { x: 0, y: 2.5, z: 0 }, rotationDeg: { x: 0, y: 0, z: 0 }, material: { kind: "plastic", color: "#112233", metalness: 0, roughness: 0.7 }, label: null, array: { rows: 1, columns: 9, pitchMm: 0 }, evidence: { status: "IMAGE_ESTIMATED", sourceIndex: 2 } }];
    expect(validateEngineeringModel(raw, ctx).value!.features[0]!.array).toEqual({ rows: 1, columns: 9, pitchMm: 0 });
  });
  it("does not treat a solid fan box as documented geometry", () => {
    const raw = engineering({ dimensions: { status: "DOCUMENTED", sourceIndex: 0 } });
    const model = validateEngineeringModel(raw, { ...ctx, canonicalName: "Maker axial fan TEST123" }).value!;
    expect(model.quality.geometry).toBe("PARTIAL");
    expect(model.quality.missingInformation.join(" ")).toContain("structural geometry is missing");
  });

  it("does not mark a partially wireable terminal set ready for wiring", () => {
    const known = documentedTerminals();
    const unknown = terminal("UNKNOWN", { geometryEvidence: { status: "DOCUMENTED", sourceIndex: 0 } });
    const model = validateEngineeringModel(engineering({ terminals: [...known, unknown] }), ctx).value!;
    expect(model.terminals.some((item) => item.wireable)).toBe(true);
    expect(model.quality.wiringReady).toBe(false);
  });
  it("marks an incomplete numbered package as partial without inventing pins", () => {
    const raw = engineering({ dimensions: { status: "DOCUMENTED", sourceIndex: 0 } });
    (raw.identity as { packageType: string | null }).packageType = "PDIP-8";
    const model = validateEngineeringModel(raw, ctx).value!;
    expect(model.terminals).toHaveLength(0);
    expect(model.quality.geometry).toBe("PARTIAL");
    expect(model.quality.missingInformation.join(" ")).toContain("8 terminals");
  });
  it("retains a documented physical number even if its electrical role is unknown", () => {
    const raw = engineering({ terminals: [terminal("P1", {number: 1, geometryEvidence: {status:"DOCUMENTED",sourceIndex:0}})] });
    const model = validateEngineeringModel(raw, ctx).value!;
    expect(model.terminals[0]).toMatchObject({number:1, kind:null, wireable:false});
  });
  it("keeps documented electrical terminal data and marks them wireable", () => {
    const result = validateEngineeringModel(engineering({ terminals: documentedTerminals(), dimensions: { status: "DOCUMENTED", sourceIndex: 0 }, operatingVoltage: { min: 3, max: 5.5, evidence: { status: "DOCUMENTED", sourceIndex: 0 } } }), ctx);
    expect(result.value).toMatchObject({ contract: GEOMETRY_CONTRACT_VERSION, units: "mm", identity: { canonicalName: "Maker TEST123", modelNumber: "TEST123" } });
    expect(result.value!.terminals.map((t) => [t.name, t.kind, t.number, t.wireable])).toEqual([["VCC", "power", 1, true], ["GND", "ground", 2, true], ["OUT", "digital", 3, true]]);
    expect(result.value!.quality).toMatchObject({ geometry: "DOCUMENTED", electrical: "DOCUMENTED" });
  });

  it("removes undocumented pin functions, numbers and voltages instead of inventing them", () => {
    const guessed = terminal("SIG", { number: 4, kind: "analog", function: "Probably an analog output", voltageNominal: 5, electricalEvidence: { status: "APPROXIMATE", sourceIndex: null } });
    const result = validateEngineeringModel(engineering({ terminals: [guessed] }), ctx);
    expect(result.value!.terminals[0]).toMatchObject({ name: "SIG", number: null, kind: null, function: null, voltage: null, wireable: false });
    expect(result.repaired).toContain("undocumented terminal electrical data removed");
    expect(result.value!.quality.electrical).toBe("UNKNOWN");
    expect(result.value!.quality.missingInformation.join(" ")).toMatch(/not offered for wiring/);
  });

  it("downgrades claims that cite no retrieved source or the wrong kind of source", () => {
    const model = engineering({ dimensions: { status: "DOCUMENTED", sourceIndex: 2 } });
    (model.bodies[0] as any).evidence = { status: "IMAGE_ESTIMATED", sourceIndex: 0 };
    const terminals = [terminal("VCC", { kind: "power", electricalEvidence: { status: "DOCUMENTED", sourceIndex: 9 } })];
    const result = validateEngineeringModel({ ...model, terminals, electrical: { operatingVoltage: { min: 3, max: 5, evidence: { status: "APPROXIMATE", sourceIndex: null } }, ratings: [{ label: "Current", value: "15 mA", evidence: { status: "DOCUMENTED", sourceIndex: 2 } }], interfaces: ["I2C"] } }, ctx);
    const value = result.value!;
    // A dimension "documented" by an image and a body "estimated from" a PDF are not trusted.
    expect(value.dimensions.width.evidence).toEqual({ status: "APPROXIMATE", sourceIndex: null });
    expect(value.bodies[0]!.evidence.status).toBe("APPROXIMATE");
    // A pin documented by a non-existent source is not wireable; undocumented voltage and ratings are removed.
    expect(value.terminals[0]).toMatchObject({ kind: null, wireable: false });
    expect(value.electrical).toEqual({ operatingVoltage: null, ratings: [], interfaces: ["I2C"] });
    expect(value.quality.geometry).toBe("APPROXIMATE");
  });

  it("downgrades an image estimate when the image was rejected", () => {
    const raw = engineering();
    (raw.bodies[0] as any).evidence = {status:"IMAGE_ESTIMATED", sourceIndex:2};
    const result = validateEngineeringModel(raw, {...ctx, rejectedImageSourceIndices:[2]});
    expect(result.value!.bodies[0]!.evidence).toEqual({status:"APPROXIMATE", sourceIndex:null});
  });

  it("does not offer power wiring without a documented ground", () => {
    const [vcc] = documentedTerminals();
    const result = validateEngineeringModel(engineering({ terminals: [vcc] }), ctx);
    expect(result.value!.terminals[0]!.wireable).toBe(false);
  });

  it("rejects structurally unusable geometry", () => {
    expect(validateEngineeringModel({ ...engineering(), bodies: [] }, ctx).value).toBeNull();
    const noDims = engineering();
    (noDims.dimensions.width as any).valueMm = null;
    expect(validateEngineeringModel(noDims, ctx).rejected).toContain("overall dimensions are required");
    expect(validateEngineeringModel({ ...engineering(), terminals: [terminal("A"), terminal("a")] }, ctx).rejected).toContain("terminal names must be unique");
    const extrusion = engineering();
    (extrusion.bodies[0] as any).shape = "extrusion";
    expect(validateEngineeringModel(extrusion, ctx).value).toBeNull();
  });

  it("supports non-PCB construction with cylinders, cutouts, features and markings", () => {
    const model = engineering();
    model.bodies.push({ ...model.bodies[0]!, id: "shaft", role: "shaft", shape: "cylinder", axis: "z", sizeMm: { width: 3, height: 10, depth: 3 }, material: { kind: "metal", color: "#C0C0C0", metalness: 1.4, roughness: 0.2 }, cutouts: [{ kind: "hole", shape: "cylinder", positionMm: { x: 0, y: 0, z: 0 }, sizeMm: { width: 1, height: 1, depth: 1 } }] } as any);
    (model as any).features = [{ id: "hdr", kind: "male-header", shape: "box", sizeMm: { width: 7.6, height: 8.5, depth: 2.5 }, positionMm: { x: 0, y: 5, z: 8 }, rotationDeg: { x: 0, y: 0, z: 0 }, material: { kind: "plastic", color: "#111111", metalness: 0, roughness: 0.8 }, label: null, array: { rows: 1, columns: 3, pitchMm: 2.54 }, evidence: { status: "IMAGE_ESTIMATED", sourceIndex: 2 } }];
    (model as any).markings = [{ text: "TEST123", surface: "top", positionMm: { x: 0, y: 5, z: 0 }, heightMm: 1.2, color: "#FFFFFF", evidence: { status: "IMAGE_ESTIMATED", sourceIndex: 2 } }];
    const value = validateEngineeringModel(model, ctx).value!;
    expect(value.bodies[1]).toMatchObject({ shape: "cylinder", axis: "z", material: { color: "#c0c0c0", metalness: 1 } });
    expect(value.features[0]).toMatchObject({ kind: "male-header", array: { columns: 3, pitchMm: 2.54 }, evidence: { status: "IMAGE_ESTIMATED", sourceIndex: 2 } });
    expect(value.markings[0]!.text).toBe("TEST123");
  });
});

describe("explicit component generation pipeline", () => {
  const original = process.env.GEMINI_API_KEY;
  let inserts: {sql:string;args:unknown[]}[], output:jest.Mock, rows:unknown[];
  const actor = {id:"student",role:Role.STUDENT} as any;
  const raw = require("../fixtures/compact-rich-geometry.json");
  const planned = () => ({...structuredClone(raw), buildPlan:[{builder:"pcb",part:0},{builder:"chip",part:1},{builder:"lead",part:2},{builder:"smd",part:3,count:3,step:[3,0,0]},{builder:"femaleHeader",part:4}]});
  const service = () => {
    const execute = jest.fn(async (sql:TemplateStringsArray,...args:unknown[])=>{inserts.push({sql:sql.join("?"),args});return 1;});
    const tx = {$executeRaw:execute,$queryRaw:jest.fn(async (sql:TemplateStringsArray)=>sql.join("?").includes("AS direct") ? rows : [])};
    return new GeneratedCatalogService({$executeRaw:execute,$transaction:async (fn:any)=>fn(tx)} as any);
  };
  beforeEach(()=>{ process.env.GEMINI_API_KEY="test-only"; inserts=[]; rows=[]; output=jest.fn(); jest.spyOn(ai,"createAiClient").mockReturnValue({models:{generateContent:output}} as any); jest.spyOn(pdf,"extractPdfSections").mockResolvedValue([]); });
  afterEach(()=>{ if(original===undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY=original; jest.restoreAllMocks(); });
  it("reuses existing catalog entries without searching or calling Gemini",async()=>{
    rows=[{key:"generated-existing",name_en:"Maker TEST123",name_ar:"Maker TEST123",direct:false,model:"TEST123"}];
    const discover=jest.spyOn(sources,"findEvidence");
    expect(await service().resolve(actor,"TEST123")).toEqual({key:"generated-existing",generated:false});
    expect(discover).not.toHaveBeenCalled(); expect(output).not.toHaveBeenCalled();
  });
  it("publishes nothing, without discovery or Gemini, when discovery is disabled and no snapshot exists",async()=>{
    const previous=process.env.COMPONENT_DISABLE_DISCOVERY;
    process.env.COMPONENT_DISABLE_DISCOVERY='1';
    const discover=jest.spyOn(sources,'findEvidence');
    try {
      await expect(service().resolve(actor,`NoEvidence ${Date.now()}ZZ`)).rejects.toThrow(/no placeholder was published/);
      expect(inserts.some((row:any)=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
      expect(discover).not.toHaveBeenCalled();
      expect(output).not.toHaveBeenCalled();
    } finally {
      if(previous===undefined) delete process.env.COMPONENT_DISABLE_DISCOVERY;
      else process.env.COMPONENT_DISABLE_DISCOVERY=previous;
    }
  });
  it("sends evidence in one request and, without a verified physical mapping, publishes the model partially verified with no terminal enabled",async()=>{
    const data='iVBORw0KGgo=';
    jest.spyOn(sources,"findEvidence").mockResolvedValue({documents:[{url:"https://maker.example/test.pdf",title:"Datasheet",format:"PDF",data:"JVBERi0xLjQ=",tier:"manufacturer"}],pages:[{url:"https://maker.example/part",title:"Part",text:"part description",tier:"manufacturer"}],images:[{url:"https://maker.example/part.png",mimeType:"image/png",data,sha256:createHash('sha256').update(data,'base64').digest('hex'),tier:"manufacturer"}]} as any);
    jest.spyOn(renderer,'renderCandidate').mockResolvedValue({top:data,bottom:data,front:data,rear:data,left:data,right:data,perspective:data});
    jest.spyOn(renderer,'validateLabCandidate').mockResolvedValue({terminalCount:1,rotations:4,serialized:true} as any);
    jest.spyOn(review,'verifyVisualCandidate').mockResolvedValue({identity:'MATCH',shape:'ok',inventory:'ok',placement:'ok',connectors:'ok',materials:'ok',markings:'ok',uncertainty:'fixture',verdict:'PASS',issues:[],corrections:[]});
    output.mockResolvedValue({text:JSON.stringify(planned()),candidates:[{finishReason:"STOP"}]});
    await expect(service().resolve(actor,"Maker TEST123")).resolves.toMatchObject({generated:true});
    const model=JSON.parse(String(inserts.find((row:any)=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))!.args[3])); expect(model.verification).toBe('PARTIALLY_VERIFIED'); expect(model.engineering.terminals.some((t:any)=>t.wireable)).toBe(false);
    // One extraction request, then two independent pin-mapping readings (mocked); an
    // invalid reading yields no mapping evidence, so no terminal is enabled for wiring.
    expect(output).toHaveBeenCalledTimes(3);
    expect(output.mock.calls.slice(1).map((call:any)=>call[0].config?.systemInstruction ?? '').every((text:any)=>String(text).includes('which documented terminal sits at which physical contact'))).toBe(true);
    const content=output.mock.calls[0]![0].contents[0].parts;
    expect(content.filter((part:any)=>part.inlineData).map((part:any)=>part.inlineData.mimeType)).toEqual(["application/pdf","image/png"]);
    expect(inserts.some(row=>row.sql.includes("UPDATE labassist_student.component_generation_attempts"))).toBe(true);
  });
  it("maps contacts from independent mocked readings, recompiles and publishes the mapping to the shared catalog",async()=>{
    const png=(seed:string)=>Buffer.from(`\x89PNG-${seed}`).toString('base64'), sha=(data:string)=>createHash('sha256').update(data,'base64').digest('hex');
    const images=['top','angle'].map(view=>({url:`https://maker.example/${view}.png`,mimeType:'image/png',data:png(view),sha256:sha(png(view)),tier:'manufacturer'}));
    jest.spyOn(sources,'findEvidence').mockResolvedValue({documents:[{url:'https://maker.example/m10.pdf',title:'Datasheet',format:'PDF',data:'JVBERi0xLjQ=',tier:'manufacturer'}],pages:[{url:'https://maker.example/m10',title:'Product',text:'Pinout: VCC supply, GND ground, SDA I2C data, SCL I2C clock',tier:'manufacturer'}],images} as any);
    const views={top:images[0]!.data,bottom:images[0]!.data,front:images[0]!.data,rear:images[0]!.data,left:images[0]!.data,right:images[0]!.data,perspective:images[0]!.data};
    jest.spyOn(renderer,'renderCandidate').mockResolvedValue(views);
    jest.spyOn(renderer,'validateLabCandidate').mockResolvedValue({terminalCount:4,rotations:4,serialized:true} as any);
    jest.spyOn(review,'verifyVisualCandidate').mockResolvedValue({identity:'MATCH',shape:'ok',inventory:'ok',placement:'ok',connectors:'ok',materials:'ok',markings:'ok',uncertainty:'fixture',verdict:'PASS',issues:[],corrections:[]});
    const holes=[-3.81,-1.27,1.27,3.81].map(x=>({kind:'hole',shape:'cylinder',diameter:1,position:[x,0,4]}));
    const candidate={revision:'B',size:[20,10.1,12],parts:[{type:'pcb',size:[20,1.6,12],position:[0,0.8,0],color:'green',cutouts:holes},{type:'maleHeader',size:[10.16,8.5,2.54],position:[0,5.85,4],rows:1,columns:4,pitch:2.54}],buildPlan:[{builder:'pcb',part:0},{builder:'maleHeader',part:1,parent:0,anchor:'top'}],pins:['VCC','GND','SDA','SCL'].map((name,i)=>({name,kind:['power','ground','sda','scl'][i],function:`${name} documented`,source:1}))};
    const identity=`Maker TEST${Date.now()}`;
    // Each mocked reading cites a photograph exactly as the request lists it (index and SHA-256).
    const listed=(request:any)=>request.contents[0].parts.flatMap((part:any)=>{const m=/^Source (\d+): manufacturer photograph, imageSha256 ([0-9a-f]{64})$/.exec(part.text??'');return m?[{index:Number(m[1]),sha:m[2]}]:[];});
    const reading=(request:any,k:number)=>{const photo=listed(request)[k]!;return {product:identity,revision:'B',observations:[{method:'image',sourceIndex:photo.index,imageSha256:photo.sha,product:identity,revision:'B',region:[0.2,0.6,0.5,0.2],view:'top',imageUp:'-z',order:'left-to-right',part:1,labels:['VCC','GND','SDA','SCL']}]};};
    const reply=(value:unknown)=>({text:JSON.stringify(value),candidates:[{finishReason:'STOP'}]});
    output.mockResolvedValueOnce(reply(candidate)).mockImplementationOnce(async(request:any)=>reply(reading(request,0))).mockImplementationOnce(async(request:any)=>reply(reading(request,1)));
    await expect(service().resolve(actor,identity)).resolves.toMatchObject({generated:true});
    expect(output).toHaveBeenCalledTimes(3);
    const insert=inserts.find(row=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))!;
    const definition=JSON.parse(String(insert.args.find(arg=>typeof arg==='string' && arg.includes('"pinMapping"'))));
    expect(definition.pinMapping.associations.map((a:any)=>[a.name,a.contactIndex,a.readings])).toEqual([['VCC',0,['a','b']],['GND',1,['a','b']],['SDA',2,['a','b']],['SCL',3,['a','b']]]);
    const vcc=definition.engineering.terminals.find((t:any)=>t.name==='VCC');
    expect(vcc).toMatchObject({terminalType:'header-pin',exit:'+y',wireable:true});
    expect(vcc.positionMm.x).toBeCloseTo(-3.81,5);
  });
  it("renders and reviews a structurally valid model with unresolved pins, then publishes it partially verified with no terminal enabled",async()=>{
    const data='iVBORw0KGgo=';
    const documents=[0,1].map(i=>({url:`https://maker.example/${i}.pdf`,title:'spec',format:'PDF',data:'JVBERi0xLjQ=',tier:'manufacturer'}));
    jest.spyOn(sources,'findEvidence').mockResolvedValue({documents,images:[{url:'https://maker.example/unit-photo.png',mimeType:'image/png',data,sha256:createHash('sha256').update(data,'base64').digest('hex')}]} as any);
    const render=jest.spyOn(renderer,'renderCandidate').mockResolvedValue({top:data,bottom:data,front:data,rear:data,left:data,right:data,perspective:data});
    const verify=jest.spyOn(review,'verifyVisualCandidate').mockResolvedValue({identity:'MATCH',shape:'ok',inventory:'ok',placement:'ok',connectors:'ok',materials:'ok',markings:'ok',uncertainty:'fixture',verdict:'PASS',issues:[],corrections:[]});
    const interactive=jest.spyOn(renderer,'validateLabCandidate');
    output.mockResolvedValue({text:JSON.stringify(require('../fixtures/live-bme280-extraction.json')),candidates:[{finishReason:'STOP'}]});
    await expect(service().resolve(actor,`Maker TEST${Date.now()}`)).resolves.toMatchObject({generated:true});
    // The reviewed render, then the published definition is rendered once more; no extra review.
    expect(render).toHaveBeenCalledTimes(2);expect(verify).toHaveBeenCalledTimes(1);expect(interactive).not.toHaveBeenCalled();
    const model=JSON.parse(String(inserts.find((row:any)=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))!.args[3])); expect(model.verification).toBe('PARTIALLY_VERIFIED'); expect(model.engineering.terminals.some((t:any)=>t.wireable)).toBe(false);
  });
  it.each(["{broken",JSON.stringify({size:[20,5,20],parts:[]}),JSON.stringify({...planned(),buildPlan:[{builder:"eval",part:0}]})])("publishes nothing after invalid output, without retry",async text=>{
    jest.spyOn(sources,"findEvidence").mockResolvedValue({documents:[],pages:[],images:[]} as any);
    output.mockResolvedValue({text,candidates:[{finishReason:"STOP"}]});
    await expect(service().resolve(actor,"Maker TEST123")).rejects.toThrow(/no placeholder was published/); expect(output).toHaveBeenCalledTimes(1);
    expect(inserts.some((row:any)=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
    expect(inserts.some(row=>row.sql.includes("UPDATE labassist_student.component_generation_attempts"))).toBe(true);
  });
  it("publishes nothing after a rate limit, without retrying",async()=>{
    jest.spyOn(sources,"findEvidence").mockResolvedValue({documents:[],pages:[],images:[]} as any);
    output.mockRejectedValue(new ApiError({message:"RESOURCE_EXHAUSTED",status:429}));
    await expect(service().resolve(actor,"Maker TEST123")).rejects.toThrow(/no placeholder was published/); expect(output).toHaveBeenCalledTimes(1);
    expect(inserts.some((row:any)=>row.sql.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
  });
});
