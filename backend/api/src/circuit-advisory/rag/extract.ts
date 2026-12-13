import type { Page, DocumentMeta } from './types';
const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)));
/** Opt-in for reviewed single-column/table documents; never silently reinterpret all PDFs. */
export function geometricRows(items:any[]):string {const rows:Array<{y:number;items:any[]}>=[];for(const item of items.filter(x=>typeof x.str==='string'&&x.str.trim()&&Array.isArray(x.transform))){const y=item.transform[5];let row=rows.find(r=>Math.abs(r.y-y)<=2);if(!row){row={y,items:[]};rows.push(row);}row.items.push(item);}return rows.sort((a,b)=>b.y-a.y).map(r=>r.items.sort((a,b)=>a.transform[4]-b.transform[4]).map(x=>x.str).join(' ')).join('\n');}
export async function extract(bytes: Buffer, meta: DocumentMeta): Promise<Page[]> {
    if (bytes.length > 10 * 1024 * 1024)
        throw Error('Document size bound');
    if (meta.mediaType === 'application/pdf') {
        if (bytes.subarray(0, 5).toString() !== '%PDF-')
            throw Error('PDF signature mismatch');
        const pdf = await (new Function('return import("pdfjs-dist/legacy/build/pdf.mjs")')() as Promise<any>);
        const task = pdf.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, disableFontFace: true, isEvalSupported: false });
        try {
            const doc = await task.promise;
            if (doc.numPages > 300)
                throw Error('PDF page limit');
            const pages: Page[] = [];
            for (let i = 1; i <= doc.numPages; i++) {
                const p = await doc.getPage(i), content = await p.getTextContent();
                const text = meta.readingOrder==='geometry-rows-v1'?geometricRows(content.items):content.items.map((x: any) => (x.str || '') + (x.hasEOL ? '\n' : ' ')).join('');
                pages.push({ page: i, section: 'PDF page ' + i, text, structure: { readingOrder:meta.readingOrder??'pdf-content-stream-v1', width: p.view[2], height: p.view[3], textItems: content.items.filter((x: any) => typeof x.str === 'string').map((x: any) => ({ text: x.str, transform: x.transform, width: x.width, height: x.height })), tables: 'Layout retained; cell associations unverified', figures: 'Not interpreted as electrical netlists', ocr: false } });
                p.cleanup();
            }
            return pages;
        }
        finally {
            await task.destroy();
        }
    }
    const raw = bytes.toString('utf8');
    if (raw.includes('\0'))
        throw Error('Binary content mismatch');
    if (meta.mediaType === 'application/json') {
        const v = JSON.parse(raw);
        if (!v || typeof v !== 'object')
            throw Error('Structured document required');
        return [{ page: null, section: 'JSON document', text: JSON.stringify(v, null, 2), structure: { format: 'json', netlistVerification: 'Untrusted structured document; schema and electrical review required', original: v } }];
    }
    if (meta.mediaType === 'text/html') {
        if (!/<(?:html|body|div|article|h[1-6])\b/i.test(raw))
            throw Error('HTML signature mismatch');
        const clean = raw.replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
        const headings = [...clean.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map(x => decode(x[2].replace(/<[^>]*>/g, '')));
        const tables = [...clean.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(x => decode(x[1].replace(/<\/(tr|th|td)>/gi, '\n').replace(/<[^>]*>/g, ' ')));
        const figures = [...clean.matchAll(/<img\b[^>]*alt=["']([^"']*)["'][^>]*>/gi)].map(x => decode(x[1]));
        return [{ page: null, section: headings[0] || meta.title, text: decode(clean.replace(/<\/(p|div|tr|h[1-6]|li)>/gi, '\n').replace(/<[^>]*>/g, ' ')).replace(/[ \t]+/g, ' '), structure: { headings, tables, figureDescriptions: figures, schematicImagesVerified: false } }];
    }
    return [{ page: null, section: meta.title, text: raw, structure: { format: 'markdown', headings: raw.match(/^#{1,6} .+$/gm) || [] } }];
}
export function chunks(pages: Page[]) {
    const out: Page[] = [];
    let total = 0;
    for (const p of pages) {
        if ((total += p.text.length) > 2000000)
            throw Error('Extracted text bound');
        const text = p.text.trim();
        if(p.structure.readingOrder==='geometry-rows-v1'){
          const headings=[...text.matchAll(/^.*(?:ABSOLUTE MAXIMUM RATINGS|ELECTRICAL \/ OPTICAL CHARACTERISTICS).*$/gm)].map(m=>m.index!);
          const boundaries=[0,...headings.filter(n=>n>0),text.length].filter((n,i,a)=>i===0||n!==a[i-1]);
          for(let i=0;i<boundaries.length-1;i++){const section=text.slice(boundaries[i],boundaries[i+1]).trim();if(!section)continue;for(let offset=0;offset<section.length;offset+=1200){const header=section.split('\n')[0];const excerpt=section.slice(Math.max(0,offset-120),offset+1200);out.push({...p,text:offset?header+'\n'+excerpt:excerpt,structure:{...p.structure,sourceSectionOffset:boundaries[i],offset,extractionLimitations:'Reviewed geometry ordering; table column semantics and rating applicability still require source review'}});if(out.length>2000)throw Error('Chunk limit');}}continue;
        }
        for (let offset = 0; offset < text.length; offset += 1500) {
            out.push({ ...p, text: text.slice(Math.max(0, offset - 180), offset + 1500), structure: { ...p.structure, offset, extractionLimitations: 'Text/layout evidence only; no schematic OCR, verified table semantics or physical testing' } });
            if (out.length > 2000)
                throw Error('Chunk limit');
        }
    }
    return out;
}
