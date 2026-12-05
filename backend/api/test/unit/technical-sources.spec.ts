import { findEvidence, publicResource } from "../../src/generated-catalog/technical-sources";
const pdf=Buffer.from("%PDF-1.4 sample");
const png=Buffer.from([137,80,78,71,13,10,26,10,0,0]);
it("retrieves cited source content and real image bytes",async()=>{
 const generateContent=jest.fn(async(_input:any)=>({candidates:[{groundingMetadata:{groundingChunks:[{web:{uri:"https://maker.example/product"}}]}}]}));
 const fetchSource=jest.fn(async (url:string)=>url.endsWith("product") ? {url,type:"text/html",body:Buffer.from('<meta property="og:image" content="https://maker.example/product.png"><a href="https://maker.example/data.pdf">datasheet</a>')} : url.endsWith(".pdf") ? {url,type:"application/pdf",body:pdf} : {url,type:"image/png",body:png});
 const evidence=await findEvidence("Maker TEST123","test","model",fetchSource as any,{models:{generateContent}} as any);
 expect(generateContent.mock.calls[0][0]).toMatchObject({model:"gemini-2.5-flash-lite",config:{tools:[{googleSearch:{}}]}});
 expect(evidence.documents[0]?.url).toBe("https://maker.example/data.pdf");
 expect(Buffer.from(evidence.documents[0]!.data,"base64")).toEqual(pdf);
 expect(Buffer.from(evidence.image.data,"base64")).toEqual(png);
 expect(fetchSource).toHaveBeenCalledTimes(4);
});
it("rejects model-invented URLs when grounding citations are absent",async()=>{
 const ai={models:{generateContent:jest.fn(async()=>({text:"https://invented.example/file.pdf",candidates:[{}]}))}};
 await expect(findEvidence("TEST123","test","model",jest.fn() as any,ai as any)).rejects.toThrow("No accessible PDF datasheet");
});
it("rejects private network destinations",async()=>{ await expect(publicResource("https://127.0.0.1/private")).rejects.toThrow("Non-public"); });
it("accepts a manufacturer-hosted direct product image with its PDF",async()=>{
 const fetchSource=jest.fn(async (url:string)=>url.endsWith(".pdf") ? {url,type:"application/pdf",body:pdf} : {url,type:"image/png",body:png});
 const evidence=await findEvidence("power supply","test","model",fetchSource as any,undefined,["https://maker.example/data.pdf","https://maker.example/product.png"]);
 expect(evidence.documents[0]?.url).toBe("https://maker.example/data.pdf");
 expect(evidence.image.url).toBe("https://maker.example/product.png");
});
