import {readFileSync} from 'fs';
import {resolve} from 'path';
import {normalizeCompactComponent} from '../../src/generated-catalog/compact-component';
import {assemblyReadinessErrors} from '../../src/generated-catalog/candidate-validation';
import {prioritizeEvidenceImages} from '../../src/generated-catalog/generated-catalog.service';
const source:any=[{index:0,url:'https://example.test/spec.pdf',title:'Spec',kind:'pdf',tier:'manufacturer'}];
const read=(name:string)=>JSON.parse(readFileSync(resolve(__dirname,'../fixtures',name),'utf8').replace(/^\uFEFF/,''));
it('rejects the recorded incomplete provider assembly before review',()=>{
 const raw=read('live-incomplete-assembly.json');
 const normalized=normalizeCompactComponent(raw,'Example',source).value!;
 const errors=assemblyReadinessErrors(raw,normalized.engineering).join(' ');
 expect(errors).toContain('documented electrical function');
 expect(errors).toContain('observed color');
 expect(errors).toContain('JST template');
 expect(errors).toContain('intersects PCB');
 expect(normalized.engineering.features.find(f=>f.id==='feature-1')?.kind).toBe('female-header');
});
it('renders a supported board while withholding publication without physical mapping evidence',()=>{
 const raw=read('compact-rich-geometry.json');
 raw.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3},{builder:'femaleHeader',part:4}];
 const result=normalizeCompactComponent(raw,'Example',source);
 expect(result.value).toBeTruthy();
 expect(assemblyReadinessErrors(raw,result.value!.engineering)).toContain('Unverified physical mapping: SIG');
 expect(result.value!.engineering.bodies[0]!.cutouts).toHaveLength(1);
});
it('prioritizes likely direct product photos while preserving every image',()=>{
 const images=['https://x.test/diagram.png','https://x.test/product-4731-04.jpg','https://x.test/other.png'].map(url=>({url,data:'',mimeType:'image/png'}));
 const evidence:any={documents:[],images};
 const ordered=prioritizeEvidenceImages('Acme 4731',evidence);
 expect(ordered.images!.map(i=>i.url)).toEqual([images[1]!.url,images[0]!.url,images[2]!.url]);
 expect(evidence.images).toEqual(images);
});

it('uses the largest resolution of the same product image without altering the snapshot',()=>{
 const images=[{url:'https://cdn.test/640x480/1234-04.jpg',width:640,height:480,data:'a',mimeType:'image/jpeg'},{url:'https://cdn.test/970x728/1234-04.jpg',width:970,height:728,data:'b',mimeType:'image/jpeg'},{url:'https://cdn.test/970x728/1234-10.jpg',width:970,height:728,data:'c',mimeType:'image/jpeg'}];
 const evidence:any={documents:[],images};const selected=prioritizeEvidenceImages('Vendor 1234',evidence);
 expect(selected.images!.map(i=>i.data)).toEqual(['b','c']);expect(evidence.images).toHaveLength(3);
});
it('permits structurally valid candidates to reach visual review while blocking incomplete publication',()=>{
 const raw=read('live-bme280-extraction.json');const sources:any=[{index:0,url:'https://example.test/chip.pdf',kind:'pdf'}, {index:1,url:'https://example.test/product.pdf',kind:'pdf'}];
 const result=normalizeCompactComponent(raw,'Example',sources);expect(result.value).toBeTruthy();
 const {structuralReadinessErrors,electricalReadinessErrors}=require('../../src/generated-catalog/candidate-validation');
 expect(structuralReadinessErrors(raw,result.value!.engineering)).toEqual([]);
 expect(electricalReadinessErrors(raw,result.value!.engineering).join(' ')).toContain('0 of 7');
});
