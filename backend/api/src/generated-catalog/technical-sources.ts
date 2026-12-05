import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request } from "node:https";
import { ServiceUnavailableException } from "@nestjs/common";
import { createAiClient } from "../suggest/aiEngine";

type Resource = { url: string; type: string; body: Buffer };
export type Evidence = { documents: { url:string; title:string; format:"PDF"; data:string }[]; image: { url:string; mimeType:string; data:string } };

// This registry contains only stable manufacturer URLs that have been reviewed in the
// catalog. It is intentionally small; unknown identities must still be discovered by a
// grounded search or supplied as an exact catalog/document reference.
export function verifiedManufacturerUrls(name: string): string[] {
  const identity = name.normalize("NFKC").replace(/[^a-z0-9]+/gi, "").toLowerCase();
  if (identity === "texasinstrumentsne555p" || identity === "ne555p") {
    return [
      "https://www.ti.com/lit/ds/symlink/ne555.pdf",
      "https://www.ti.com/product/NE555/part-details/NE555P",
    ];
  }
  // A generic recommendation still needs a stable, manufacturer-hosted source to
  // identify one representative low-voltage variant. This is the direct AMT Pumps
  // 12 V product page and it links the matching datasheet and product image.
  if (identity === "waterpump")
    return ["https://www.amtpumps.com/site/product/12-volt-dc-submersible/"];
  // Use a reviewed low-voltage representative for a generic power-supply
  // recommendation. The datasheet and product image are both hosted by the
  // manufacturer; the latter is supplied directly because the product pages
  // render their gallery client-side.
  if (identity === "powersupply")
    return [
      "https://www.meanwell.com/Upload/PDF/LRS-50/LRS-50-SPEC.PDF",
      "https://www.meanwell.com/Upload/LRS.png?w=200&h=150&mode=crop",
    ];
  return [];
}

function publicAddress(ip:string) {
  if (isIP(ip) !== 4) return false;
  const [a,b,c] = ip.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
}
/** Only connect to vetted public IPv4 addresses; pin DNS, limit redirects, bytes and time. */
export async function publicResource(url:string, limit=8_000_000, redirects=3):Promise<Resource> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || (parsed.port && parsed.port !== "443")) throw new Error("Unsupported source URL");
  const addresses = (await lookup(parsed.hostname, {all:true,verbatim:true})).filter(item => item.family === 4);
  if (!addresses.length || addresses.some(item => !publicAddress(item.address))) throw new Error("Non-public source address");
  const address = addresses[0]!.address;
  return new Promise((resolve,reject) => {
    const req = request(parsed, {headers:{"User-Agent":"LabAssist/1.0","Accept":"text/html,application/pdf,image/png,image/jpeg,image/webp"}, lookup:((_host:any,options:any,cb:any)=>options?.all ? cb(null,[{address,family:4}]) : cb(null,address,4)) as any}, res => {
      const status=res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location && redirects > 0) { res.resume(); void publicResource(new URL(res.headers.location,parsed).toString(),limit,redirects-1).then(resolve,reject); return; }
      if (status !== 200) { res.resume(); reject(new Error("Source unavailable")); return; }
      const chunks:Buffer[]=[]; let size=0;
      res.on("data", chunk => { size += chunk.length; if (size > limit) { req.destroy(new Error("Source too large")); return; } chunks.push(chunk); });
      res.on("end",()=>resolve({url:parsed.toString(),type:String(res.headers["content-type"] ?? "").split(";")[0]!.toLowerCase(),body:Buffer.concat(chunks)}));
      res.on("error",reject);
    });
    req.setTimeout(5000,()=>req.destroy(new Error("Source timeout"))); req.on("error",reject); req.end();
  });
}
function imageUrl(html:string,base:string,name:string):string|null {
  const tags=html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    if (!/\b(?:property|name)\s*=\s*["'](?:og:image|twitter:image)["']/i.test(tag)) continue;
    const content=/\bcontent\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!content) continue;
    try { const image=new URL(content.replace(/&amp;/g,"&"),base); if (image.protocol === "https:") return image.toString(); } catch {}
  }
  const model = name.split(/\s+/).find(word => /[0-9]/.test(word) && word.length >= 4);
  for (const tag of html.match(/<ti-image\b[^>]*>/gi) ?? []) {
    const content = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (content) try { const image = new URL(content.replace(/&amp;/g,"&"),base); if (image.protocol === "https:") return image.toString(); } catch {}
  }
  if (model) for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    if (!tag.toLowerCase().includes(model.toLowerCase())) continue;
    const content = /\b(?:src|data-src)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (content) try { const image = new URL(content.replace(/&amp;/g,"&"),base); if (image.protocol === "https:") return image.toString(); } catch {}
  }
  return null;
}
function imageType(body:Buffer,type:string) {
  if (type === "image/png" && body.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return type;
  if (type === "image/jpeg" && body[0] === 255 && body[1] === 216 && body[2] === 255) return type;
  if (type === "image/webp" && body.toString("ascii",0,4)==="RIFF" && body.toString("ascii",8,12)==="WEBP") return type;
  return null;
}
const sourceFamily = (url: string) => {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "").split(".");
    return host.length >= 2 ? host.slice(-2).join(".") : host.join(".");
  } catch { return ""; }
};
function decodeHtml(value:string):string {
  return value.replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#x27;|&#39;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">");
}
/**
 * Legacy source discovery used by the catalog before Gemini Search Grounding was enabled.
 * It returns only links present in the search response; all evidence is still fetched and
 * validated below, so a search snippet can never become a technical claim by itself.
 */
async function legacySearchUrls(name:string, fetchSource:(url:string,limit?:number,redirects?:number)=>Promise<Resource>):Promise<string[]> {
  const lowVoltageHint = /\b(?:water\s+pump|pump|fan|power\s+supply)\b/i.test(name) && !/\d/.test(name) ? " 12V DC low voltage" : "";
  const query = encodeURIComponent(`${name}${lowVoltageHint} datasheet manufacturer product page`);
  try {
    const page = await fetchSource(`https://html.duckduckgo.com/html/?q=${query}`, 2_000_000);
    if (page.type !== "text/html") return [];
    const urls:string[] = [];
    for (const match of page.body.toString("utf8").matchAll(/<a\b[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["']/gi)) {
      let href = decodeHtml(match[1]!);
      try {
        if (href.startsWith("//")) href = `https:${href}`;
        const parsed = new URL(href);
        if (parsed.hostname.endsWith("duckduckgo.com") && parsed.pathname === "/l/") {
          const target = parsed.searchParams.get("uddg");
          if (target) href = decodeURIComponent(target);
        }
        const candidate = new URL(href);
        if (candidate.protocol === "https:" && !candidate.hostname.endsWith("duckduckgo.com")) {
          const normalized = candidate.toString();
          if (!urls.includes(normalized)) urls.push(normalized);
        }
      } catch { /* malformed result links are ignored */ }
      if (urls.length >= 8) break;
    }
    return urls;
  } catch {
    return [];
  }
}
/** Search citations are supplied by Gemini metadata, never by model-generated URL text. */
export async function findEvidence(name:string, apiKey:string, model:string, fetchSource=publicResource, ai=createAiClient(apiKey), storedUrls:string[]=[]):Promise<Evidence> {
  let response;
  // Gemini 2.5 Flash-Lite offers free-tier search where the account has access.
  // Do not retry the paid-only Search tool on the extraction model.
  const verified = verifiedManufacturerUrls(name);
  if (!storedUrls.length && !verified.length) {
    const legacyUrls = await legacySearchUrls(name, fetchSource);
    if (legacyUrls.length) storedUrls = legacyUrls;
    else {
      try { response = await ai.models.generateContent({model:"gemini-2.5-flash-lite",contents:`Find manufacturer datasheets and product pages with photographs for the exact component ${JSON.stringify(name)}. Do not guess.`,config:{tools:[{googleSearch:{}}],maxOutputTokens:512,abortSignal:AbortSignal.timeout(20000)}}); }
      catch { throw new ServiceUnavailableException("Free technical source discovery is unavailable. An accessible manufacturer datasheet and exact product image are required."); }
    }
  }
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const urls = [...new Set([...storedUrls,...verified,...chunks.flatMap(chunk => chunk.web?.uri ? [chunk.web.uri] : [])])].slice(0,8);
  const documents:Evidence["documents"]=[]; let image:Evidence["image"]|undefined;
  for (let index=0; index<urls.length && index<12; index++) {
    const url=urls[index]!;
    try {
      const page=await fetchSource(url);
      if (page.type.startsWith("image/") && !image) {
        const mimeType=imageType(page.body,page.type);
        if (mimeType) image={url:page.url,mimeType,data:page.body.toString("base64")};
        continue;
      }
      if (page.type !== "text/html" && page.type !== "application/pdf") continue;
      if (page.type === "application/pdf" && page.body.subarray(0,5).toString() === "%PDF-") documents.push({url:page.url,title:new URL(page.url).hostname,format:"PDF",data:page.body.toString("base64")});
      if (!image && page.type === "text/html") {
        const src=imageUrl(page.body.toString("utf8"),page.url,name);
        if (src) { const picture=await fetchSource(src,4_000_000); const mimeType=imageType(picture.body,picture.type); if(mimeType) image={url:picture.url,mimeType,data:picture.body.toString("base64")}; }
      }
      if (page.type === "text/html") {
        for (const match of page.body.toString("utf8").matchAll(/href\s*=\s*["']([^"']+\.pdf(?:\?[^"']*)?)["']/gi)) {
          try { const candidate=new URL(match[1]!.replace(/&amp;/g,"&"),page.url); if (candidate.protocol === "https:" && !urls.includes(candidate.toString())) urls.push(candidate.toString()); } catch { /* invalid link */ }
          if (urls.length >= 12) break;
        }
      }
      // Keep searching until the PDF and image belong to the same source family. A
      // generic query often returns an unrelated datasheet and product photograph;
      // pairing those would make multimodal extraction reject the component.
      if (image && documents.some(document => sourceFamily(document.url) === sourceFamily(image!.url))) break;
    } catch { /* A blocked or unavailable source is never treated as evidence. */ }
  }
  const family = image ? sourceFamily(image.url) : "";
  const matchedDocuments = family ? documents.filter(document => sourceFamily(document.url) === family) : [];
  if (!matchedDocuments.length || !image) throw new ServiceUnavailableException("No accessible PDF datasheet and reference image were found for this exact identity. Specify the manufacturer and model.");
  return {documents: matchedDocuments, image};
}
