import {it,expect,vi} from 'vitest';
import {ReportAssets,REPORT_ASSET_PREFIX} from '../../../shared/reports/report-assets';
function fixture(){const files=new Map<string,string>();const client={account:{id:'a'},authorizedRequest:vi.fn(async(path:string,method?:string,body?:any):Promise<any>=>{if(method==='POST'){files.set(body.id,body.base64);return {id:body.id};}const id=path.split('/').at(-1)!;if(!files.has(id))throw Error('not found');return {base64:files.get(id),mime:'text/plain'};})};return {client,files,assets:new ReportAssets(client as any,'p','a')};}
it('roundtrips nested image data, Unicode and original PowerPoint bytes without inline JSON bloat',async()=>{
 const {client,files,assets}=fixture();const image='data:image/svg+xml;base64,'+'عربي🙂'.repeat(300000),original='A'.repeat(5*1024*1024);const content={meta:{title:'CropBot'},sections:[{blocks:[{url:image},{url:image}]}],imported:{name:'original.pptx',package:original},nil:null,flag:true};
 const encoded=await assets.encode(content);expect(JSON.stringify(encoded.content).length).toBeLessThan(3000);expect(encoded.assetIds.length).toBeGreaterThan(2);expect(new Set(encoded.assetIds).size).toBe(encoded.assetIds.length);
 const fresh=new ReportAssets(client as any,'p','a');expect(await fresh.decode(encoded.content)).toEqual(content);const calls=client.authorizedRequest.mock.calls.length;expect(await fresh.encode(content)).toEqual(encoded);expect(client.authorizedRequest.mock.calls.length).toBe(calls);expect(files.size).toBe(encoded.assetIds.length);
});
it('retries interrupted uploads with the same chunk IDs and never publishes missing parts',async()=>{
 const {client,assets}=fixture();const original=client.authorizedRequest.getMockImplementation()!;let failed=false;client.authorizedRequest.mockImplementation(async(path,method,body)=>{if(!failed){failed=true;throw Error('lost upload response');}return original(path,method,body);});
 const content={image:'data:image/png;base64,YQ=='};await expect(assets.encode(content)).rejects.toThrow();const id=(client.authorizedRequest.mock.calls[0][2] as any).id;const encoded=await assets.encode(content);expect(encoded.assetIds).toEqual([id]);expect(await assets.decode(encoded.content)).toEqual(content);
});
it('rejects malformed, empty, missing and oversized asset references',async()=>{
 const {assets,files}=fixture();for(const ref of ['invalid','[]','["bad"]','{}'])await expect(assets.decode({image:REPORT_ASSET_PREFIX+ref})).rejects.toThrow();
 await expect(assets.encode({imported:{package:''}})).rejects.toThrow();const id=crypto.randomUUID();await expect(assets.decode(REPORT_ASSET_PREFIX+JSON.stringify([id]))).rejects.toThrow();
 files.set(id,btoa('a'.repeat(2*1024*1024+1)));await expect(assets.decode(REPORT_ASSET_PREFIX+JSON.stringify([id]))).rejects.toThrow();
});
it('blocks account changes during asset transfer and preserves literal namespace text',async()=>{
 const {client,assets}=fixture();const literal=REPORT_ASSET_PREFIX+'a technical example';const encoded=await assets.encode({text:literal});expect(await assets.decode(encoded.content)).toEqual({text:literal});
 client.account.id='other';await expect(assets.encode({})).rejects.toThrow();await expect(assets.decode({})).rejects.toThrow();
});
