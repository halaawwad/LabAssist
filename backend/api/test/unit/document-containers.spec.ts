import * as CFB from 'cfb';
import { validateCompoundDocument, validateZipContainer } from '../../src/communication/document-containers';
function zip(entries:Record<string,string>) { const c=CFB.utils.cfb_new(); for(const [name,body] of Object.entries(entries)) CFB.utils.cfb_add(c,name,Buffer.from(body)); return CFB.write(c,{type:'buffer',fileType:'zip'}) as Buffer; }
function ole(name:string) { const c=CFB.utils.cfb_new();CFB.utils.cfb_add(c,name,Buffer.from('valid document stream'));return CFB.write(c,{type:'buffer',fileType:'cfb'}) as Buffer; }
describe('document container validation',()=>{
 it('accepts a structured Office document and rejects a different Office type',async()=>{
  const doc=zip({'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>','word/document.xml':'<document/>'});
  await expect(validateZipContainer(doc,'.docx')).resolves.toBeUndefined();
  await expect(validateZipContainer(doc,'.xlsx')).rejects.toThrow();
  await expect(validateZipContainer(Buffer.from('PK\u0003\u0004broken'),'.zip')).rejects.toThrow();
 });
 it('validates legacy compound document streams',()=>{
  const doc=ole('WordDocument'); expect(()=>validateCompoundDocument(doc,'.doc')).not.toThrow();expect(()=>validateCompoundDocument(doc,'.xls')).toThrow();
  expect(()=>validateCompoundDocument(Buffer.from('d0cf11e0a1b11ae1','hex'),'.doc')).toThrow();
 });
});
