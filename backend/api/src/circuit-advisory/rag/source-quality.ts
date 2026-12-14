/** Retrieval bodies are untrusted. HTTP200 alone never establishes a technical document. */
export function validateSourceBody(url:string,body:Buffer,mediaType:string){
 const head=body.subarray(0,16000).toString('utf8');
 if(/\.pdf$/i.test(new URL(url).pathname)&&body.subarray(0,5).toString()!=='%PDF-')throw Error('Expected PDF source returned a non-PDF body');
 if(mediaType==='text/html'&&/<title[^>]*>\s*(?:access[^<]*denied|attention required|just a moment|request rejected|robot check|verify[^<]*human)/i.test(head))throw Error('Access challenge is not engineering evidence');
}
