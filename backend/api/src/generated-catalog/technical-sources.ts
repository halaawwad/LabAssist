import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request } from "node:https";
import { compactIdentity, modelTokens } from "../suggest/exact-identity";
import type { TavilyFailure, TavilySearch } from "./tavily";
import type { PdfSection } from "./pdf-evidence";
import {inspectImage,imageCrops,hashDistance} from './image-quality';
import {createHash} from 'node:crypto';

export type Resource = { url: string; type: string; body: Buffer };
export type FetchSource = (url: string, limit?: number, redirects?: number, timeoutMs?: number) => Promise<Resource>;
export type SourceTier = "manufacturer" | "distributor" | "other";
export type EvidenceDocument = { url: string; title: string; format: "PDF"; data: string; tier?: SourceTier };
export type EvidenceImage = { url: string; mimeType: string; data: string; tier?: SourceTier; width?:number; height?:number; sha256?:string; perceptualHash?:string; sharpness?:number; reason?:string; sourcePage?:string; crop?:{x:number;y:number;width:number;height:number} };
/** Relevant text of an HTML product or documentation page, as untrusted evidence. */
export type EvidencePage = { url: string; title: string; text: string; tier?: SourceTier };
/**
 * Downloaded evidence for one exact identity. `image` is the first image (kept for
 * existing callers); `images` and `pages` were added for multimodal extraction.
 */
export type Evidence = {
  documents: EvidenceDocument[];
  image?: EvidenceImage;
  images?: EvidenceImage[];
  pages?: EvidencePage[];
  pdfSections?: PdfSection[];
  /** Extractor version of pdfSections; older sections are re-extracted locally. */
  pdfSectionsVersion?: number;
  discovery?: { queries: number; candidates: number; rejected: number; searchFailure?: TavilyFailure; imageQueries?:string[]; imageRejected?:{url:string;reason:string}[]; originalPhotographs?:number; uniqueViewpoints?:null; derivedCrops?:number };
};

// This registry contains only stable manufacturer URLs that have been reviewed in the
// catalog. It is intentionally small; unknown identities are discovered with Tavily or
// supplied as an exact catalog/document reference.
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
  const [a = 0,b = 0,c = 0] = ip.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
}
/**
 * Only connect to vetted public IPv4 addresses; pin DNS, limit redirects (each target
 * is validated again), bytes, idle time and total time.
 */
export async function publicResource(url:string, limit=8_000_000, redirects=3, timeoutMs=15000):Promise<Resource> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || (parsed.port && parsed.port !== "443")) throw new Error("Unsupported source URL");
  const addresses = (await lookup(parsed.hostname, {all:true,verbatim:true})).filter(item => item.family === 4);
  if (!addresses.length || addresses.some(item => !publicAddress(item.address))) throw new Error("Non-public source address");
  const address = addresses[0]!.address;
  const started = Date.now();
  return new Promise((settleResolve,settleReject) => {
    let total: NodeJS.Timeout | undefined;
    const resolve = (value: Resource) => { clearTimeout(total); settleResolve(value); };
    const reject = (error: unknown) => { clearTimeout(total); settleReject(error); };
    const req = request(parsed, {headers:{"User-Agent":"LabAssist/1.0","Accept":"text/html,application/pdf,image/png,image/jpeg,image/webp"}, lookup:((_host:any,options:any,cb:any)=>options?.all ? cb(null,[{address,family:4}]) : cb(null,address,4)) as any}, res => {
      const status=res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
        res.resume();
        const remaining = timeoutMs - (Date.now() - started);
        if (remaining <= 0) { reject(new Error("Source timeout")); return; }
        void publicResource(new URL(res.headers.location,parsed).toString(),limit,redirects-1,remaining).then(resolve,reject);
        return;
      }
      if (status !== 200) { res.resume(); reject(new Error("Source unavailable")); return; }
      const declared = Number(res.headers["content-length"]);
      if (Number.isFinite(declared) && declared > limit) { req.destroy(new Error("Source too large")); return; }
      const chunks:Buffer[]=[]; let size=0;
      res.on("data", chunk => { size += chunk.length; if (size > limit) { req.destroy(new Error("Source too large")); return; } chunks.push(chunk); });
      res.on("end",()=>resolve({url:parsed.toString(),type:String(res.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase(),body:Buffer.concat(chunks)}));
      res.on("error",reject);
    });
    total = setTimeout(() => req.destroy(new Error("Source timeout")), timeoutMs);
    total.unref();
    req.setTimeout(5000,()=>req.destroy(new Error("Source timeout")));
    req.on("error",reject);
    req.end();
  });
}
/** Reject common site furniture before fetching or presenting it as product evidence. */
/** A source URL without tracking parameters or fragment, for de-duplication. */
export function canonicalSourceUrl(url: string): string {
  try { const u = new URL(url); u.hash = ''; for (const key of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|source$)/i.test(key)) u.searchParams.delete(key); return u.toString(); } catch { return url; }
}
export function irrelevantImageUrl(url: string): boolean {
  try {
    const path = decodeURIComponent(new URL(url).pathname).toLowerCase();
    // Site-wide assets (logos, share cards such as og-image or socialmedia images) are never product photographs.
    return /(?:^|[\/_\-.])(logo|favicon|icon|avatar|banner|advert|tracking|pixel|sprite|badge|social|socialmedia|og|opengraph|share|placeholder)(?:[\/_\-.]|$)/i.test(path);
  } catch { return true; }
}
/** Only reject an explicit contradictory package; absence of a label is uncertain. */
export function imagePackageConflict(identity: string, candidate: string): boolean {
  const pack = (value: string) => {
    const hit = /\b(PDIP|DIP|SOIC|TSSOP|SOP|QFN|QFP)\b/i.exec(value)?.[1]?.toUpperCase();
    return hit === "PDIP" ? "DIP" : hit;
  };
  const expected = pack(identity), found = pack(candidate);
  return Boolean(expected && found && expected !== found);
}
/** Reject image URLs explicitly naming another alphanumeric model. */
export function imageModelConflict(identity:string,url:string):boolean {
  const expected=modelTokens(identity).filter(t=>/[a-z]/i.test(t)&&/\d/.test(t));
  let filename:string;try{filename=decodeURIComponent(new URL(url).pathname).split('/').pop()!.toLowerCase();}catch{return true;}
  const numeric:string[]=identity.match(/\b\d{4,}\b/g)??[];
  // Product SKU plus a gallery index is a positive match, not a new model.
  if (numeric.some(sku => new RegExp(`(?:^|[^0-9])${sku}(?=$|[^0-9])`).test(filename))) return false;
  const found=sourceTier(url,identity)==='distributor' ? [] : (filename.match(/[a-z]{1,8}\d{3,}[a-z0-9]*/g)??[]);
  if(expected.length && found.length>0 && !found.some(token=>expected.includes(token))) return true;
  // Only treat a numeric gallery prefix as a conflicting SKU on the requested
  // manufacturer's own host. Distributor filenames often use internal IDs.
  const sku=/^(\d{4,})[-_]\d{1,3}(?:\D|$)/.exec(filename)?.[1];
  return sourceTier(url,identity)==='manufacturer' && numeric.length>0 && !!sku && !numeric.includes(sku);
}
/** A third-party numeric gallery prefix is ambiguous, not proof of a different model. */
function ambiguousNumericGallery(identity:string,url:string,tier:SourceTier):boolean {
  if(tier !== 'other') return false;
  const expected:string[]=identity.match(/\b\d{4,}\b/g)??[];
  if(!expected.length) return false;
  try { const filename=decodeURIComponent(new URL(url).pathname).split('/').pop()!; const sku=/^(\d{4,})[-_]\d{1,3}(?:\D|$)/.exec(filename)?.[1]; return !!sku && !expected.includes(sku); }
  catch { return true; }
}
function imageUrls(html:string,base:string,name:string):string[] {
  const found: string[] = [];
  const add = (value: string) => {
    try {
      const url = new URL(value.replace(/&amp;/g,"&"),base);
      // Structured data often joins a CDN root and a path into a double slash that the CDN rejects.
      url.pathname = url.pathname.replace(/\/{2,}/g, "/");
      if (url.protocol === "https:" && !irrelevantImageUrl(url.toString()) && !found.includes(url.toString())) found.push(url.toString());
    } catch { /* Ignore malformed URLs. */ }
  };
  const tags=html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    if (!/\b(?:property|name)\s*=\s*["'](?:og:image|twitter:image)["']/i.test(tag)) continue;
    const content=/\bcontent\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!content) continue;
    add(content);
  }
  // Structured product data supplies candidates, never proof of exact identity.
  for (const tag of html.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script\s*>/gi) ?? []) {
    try {
      const json = JSON.parse(tag.replace(/^<script\b[^>]*>/i, "").replace(/<\/script\s*>$/i, ""));
      const visit = (value: any, depth: number) => {
        if (depth > 8 || !value || typeof value !== "object") return;
        if (Array.isArray(value)) { for (const item of value.slice(0, 32)) visit(item, depth + 1); return; }
        if (String(value["@type"] ?? "").toLowerCase() === "product") {
          const images = Array.isArray(value.image) ? value.image : [value.image];
          for (const image of images.slice(0, 12)) {
            const url = typeof image === "string" ? image : image?.url;
            if (typeof url === "string") add(url);
          }
        }
        for (const child of Object.values(value).slice(0, 32)) visit(child, depth + 1);
      };
      visit(json, 0);
    } catch { /* Invalid structured data is ignored. */ }
  }
  const model = name.split(/\s+/).find(word => /[0-9]/.test(word) && word.length >= 4);
  for (const tag of html.match(/<ti-image\b[^>]*>/gi) ?? []) {
    const content = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (content) add(content);
  }
  if (model) for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    if (!tag.toLowerCase().includes(model.toLowerCase()) && !/product[-_ ]?(?:image|gallery|photo)|gallery[-_ ]?(?:image|item)/i.test(tag)) continue;
    for(const match of tag.matchAll(/\b(?:src|data-src|data-zoom-image|data-large_image|data-original)\s*=\s*["']([^"']+)["']/gi)) add(match[1]!);
    const srcset=/\b(?:srcset|data-srcset)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if(srcset) for(const item of srcset.split(',').reverse()) {const url=item.trim().split(/\s+/)[0]; if(url)add(url);}
  }
  return found.slice(0, 12);
}
function imageType(body:Buffer,type:string) {
  if (type === "image/png" && body.length>=45 && body.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && body.toString('ascii',body.length-8,body.length-4)==='IEND') return type;
  if (type === "image/jpeg" && body.length>=50 && body[0] === 255 && body[1] === 216 && body[2] === 255 && body[body.length-2]===255 && body[body.length-1]===217) return type;
  if (type === "image/webp" && body.length>=30 && body.toString("ascii",0,4)==="RIFF" && body.toString("ascii",8,12)==="WEBP" && body.readUInt32LE(4)+8<=body.length) return type;
  return null;
}
/** Read dimensions from PNG/JPEG headers without decoding untrusted image pixels. */
export function imageDimensions(body: Buffer, mime: string): {width: number; height: number} | null {
  if (mime === "image/png" && body.length >= 24 && body.toString("ascii", 12, 16) === "IHDR")
    return {width:body.readUInt32BE(16), height:body.readUInt32BE(20)};
  if (mime === "image/jpeg") {
    let pos = 2;
    while (pos + 9 < body.length) {
      if (body[pos] !== 0xff) break;
      const marker = body[pos + 1]!;
      const length = body.readUInt16BE(pos + 2);
      if (length < 2 || pos + 2 + length > body.length) break;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))
        return {height:body.readUInt16BE(pos + 5),width:body.readUInt16BE(pos + 7)};
      pos += 2 + length;
    }
  }
  if (mime === 'image/webp' && body.length>=30) {
    const kind=body.toString('ascii',12,16);
    if(kind==='VP8X') return {width:1+body.readUIntLE(24,3),height:1+body.readUIntLE(27,3)};
    if(kind==='VP8 ' && body.length>=30 && body[23]===0x9d && body[24]===0x01 && body[25]===0x2a) return {width:body.readUInt16LE(26)&0x3fff,height:body.readUInt16LE(28)&0x3fff};
    if(kind==='VP8L' && body.length>=25 && body[20]===0x2f){const bits=body.readUInt32LE(21);return {width:(bits&0x3fff)+1,height:((bits>>>14)&0x3fff)+1};}
  }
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

// ---------------------------------------------------------------------------------
// Tavily-based discovery and retrieval.
// ---------------------------------------------------------------------------------

/** Manufacturer and trusted distributor hosts. Manufacturer documentation ranks first. */
const MANUFACTURER_HOSTS: Record<string, string[]> = {
  "texas instruments": ["ti.com"], ti: ["ti.com"], "analog devices": ["analog.com"], maxim: ["analog.com", "maximintegrated.com"],
  stmicroelectronics: ["st.com"], st: ["st.com"], microchip: ["microchip.com"], atmel: ["microchip.com"], nxp: ["nxp.com"],
  onsemi: ["onsemi.com"], "on semiconductor": ["onsemi.com"], infineon: ["infineon.com"], toshiba: ["toshiba.semicon-storage.com", "toshiba.com"],
  espressif: ["espressif.com"], "raspberry pi": ["raspberrypi.com"], arduino: ["arduino.cc"], bosch: ["bosch-sensortec.com"],
  sensirion: ["sensirion.com"], vishay: ["vishay.com"], rohm: ["rohm.com"], renesas: ["renesas.com"], nordic: ["nordicsemi.com"],
  "silicon labs": ["silabs.com"], diodes: ["diodes.com"], nexperia: ["nexperia.com"], murata: ["murata.com"], tdk: ["tdk.com"],
  yageo: ["yageo.com"], kemet: ["kemet.com"], bourns: ["bourns.com"], "te connectivity": ["te.com"], molex: ["molex.com"],
  amphenol: ["amphenol.com"], jst: ["jst-mfg.com"], "mean well": ["meanwell.com"], adafruit: ["adafruit.com"], sparkfun: ["sparkfun.com"],
  dfrobot: ["dfrobot.com"], seeed: ["seeedstudio.com"], pololu: ["pololu.com"], waveshare: ["waveshare.com"], wch: ["wch-ic.com"],
  "monolithic power": ["monolithicpower.com"], allegro: ["allegromicro.com"], melexis: ["melexis.com"], honeywell: ["honeywell.com"],
  omron: ["omron.com"], panasonic: ["panasonic.com"], cui: ["cuidevices.com"], "u-blox": ["u-blox.com"], semtech: ["semtech.com"],
  hoperf: ["hoperf.com"], quectel: ["quectel.com"], simcom: ["simcom.com"], "lite-on": ["liteon.com"], kingbright: ["kingbrightusa.com"],
  everlight: ["everlight.com"], winbond: ["winbond.com"], "amt pumps": ["amtpumps.com"],
};
const DISTRIBUTOR_HOSTS = ["digikey.com", "mouser.com", "farnell.com", "newark.com", "element14.com", "arrow.com", "rs-online.com", "lcsc.com", "tme.eu", "adafruit.com", "sparkfun.com", "pololu.com", "robotshop.com", "seeedstudio.com", "dfrobot.com"];
const ALL_MANUFACTURER_HOSTS = [...new Set(Object.values(MANUFACTURER_HOSTS).flat())];
const hostMatches = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Manufacturer of the requested identity first, then any known manufacturer, then distributors. */
export function sourceTier(url: string, name: string, manufacturer?: string | null): SourceTier {
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return "other"; }
  const text = `${manufacturer ?? ""} ${name}`.toLowerCase();
  const own = Object.entries(MANUFACTURER_HOSTS).filter(([maker]) => new RegExp(`\\b${maker.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}\\b`).test(text)).flatMap(([, hosts]) => hosts);
  if (own.some((domain) => hostMatches(host, domain))) return "manufacturer";
  if (DISTRIBUTOR_HOSTS.some((domain) => hostMatches(host, domain))) return "distributor";
  if (ALL_MANUFACTURER_HOSTS.some((domain) => hostMatches(host, domain))) return "manufacturer";
  return "other";
}
const TIER_WEIGHT: Record<SourceTier, number> = { manufacturer: 30, distributor: 20, other: 10 };

/**
 * Identity matching for candidate evidence. "exact": the full model number (or, for an
 * identity without one, every distinctive word) occurs. "family": only the family base
 * (NE555 for NE555P) occurs, which datasheets covering several packages often do.
 * Anything else is unrelated and rejected, so another variant's data is never used.
 */
export function identityRelevance(name: string, text: string): "exact" | "family" | null {
  // Part numbers are compared on word boundaries, so "ne555.pdf" contains NE555 but
  // not NE555P, and NE555P never matches NE555PW (a different package). Hyphens are
  // tried both ways: joined ("HC-SR04" = "hcsr04") and as separators ("test123-a.pdf").
  const lower = text.normalize("NFKC").toLowerCase();
  const joined = ` ${lower.replace(/[-_‐-―]+/g, "").replace(/[^a-z0-9]+/g, " ")} `;
  const split = ` ${lower.replace(/[^a-z0-9]+/g, " ")} `;
  const has = (token: string) => joined.includes(` ${token} `) || split.includes(` ${token} `);
  const tokens = modelTokens(name);
  if (tokens.length) {
    if (tokens.some(has)) return "exact";
    const families = tokens.map((token) => token.replace(/[a-z]{1,3}$/, "")).filter((base) => base.length >= 4 && /\d/.test(base) && !tokens.includes(base));
    return families.some(has) ? "family" : null;
  }
  const haystack = compactIdentity(text);
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3).map(compactIdentity).filter(Boolean);
  return words.length && words.every((word) => haystack.includes(word)) ? "exact" : null;
}

/** An explicit commercial numeric identifier must not be substituted by an internal chip model. */
export function exactProductPage(name:string,url:string,title:string):boolean {
  const ids=name.match(/\b\d{4,}\b/g) ?? [];
  if (!ids.length) return identityRelevance(name,`${url} ${title}`)==='exact';
  const candidate=`${url} ${title}`.toLowerCase();
  return ids.every(id=>new RegExp(`(^|[^0-9])${id}([^0-9]|$)`).test(candidate));
}

/** True when at least one retrieved page, document or PDF section names the exact product. */
export function hasExactIdentityEvidence(name:string,evidence:Evidence):boolean {
  if((evidence.pages ?? []).some(p=>exactProductPage(name,p.url,p.title) || identityRelevance(name,`${p.title} ${p.text}`)==='exact')) return true;
  if((evidence.documents ?? []).some(d=>identityRelevance(name,`${d.url} ${d.title}`)==='exact')) return true;
  return (evidence.pdfSections ?? []).some(s=>identityRelevance(name,s.text)==='exact');
}
export function boardEvidenceReadiness(name:string,evidence:Evidence):string[] {
  const exactPages=(evidence.pages ?? []).filter(p=>exactProductPage(name,p.url,p.title));
  const board=/\b(breakout|development board|dev board|module|pcb|board)\b/i.test(name) || exactPages.some(p=>/\b(breakout|development board|dev board|module|pcb|board)\b/i.test(`${p.title} ${p.text}`));
  if(!board) return [];
  const photos=(evidence.images ?? (evidence.image?[evidence.image]:[])).filter(i=>!!i.sourcePage && exactPages.some(p=>p.url===i.sourcePage) && !i.crop);
  const missing:string[]=[];
  if(photos.length<2) missing.push('multiple exact-product PCB photographs including front and back');
  const text=[...exactPages.map(p=>p.text),...(evidence.pdfSections ?? []).map(s=>s.text)].join(' ');
  if(!/\b(dimensions?|width|length|mm)\b/i.test(text)) missing.push('board dimensions');
  if(!/\b(pinout|pins?|terminals?|connectors?)\b/i.test(text)) missing.push('external terminal and connector documentation');
  if(!/\b(schematic|pinout|ground|gnd|voltage)\b/i.test(text)) missing.push('electrical mapping documentation');
  return missing;
}

function htmlTitle(html: string) {
  return decodeHtml(/<title[^>]*>([^<]{1,200})<\/title>/i.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim();
}
/** Visible text of an HTML page: scripts, styles and markup removed, entities decoded. */
export function htmlText(html: string) {
  return decodeHtml(
    html
      .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h\d)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  ).replace(/&nbsp;|&#160;/gi, " ").replace(/[ \t\f\v]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}
/** Up to `max` characters starting a little before the first mention of the identity. */
function relevantExcerpt(text: string, name: string, max = 12000) {
  const lower = text.toLowerCase();
  const needles = [...modelTokens(name), ...name.toLowerCase().split(/\s+/).filter((w) => w.length >= 4)];
  const positions = needles.map((needle) => lower.indexOf(needle)).filter((index) => index >= 0);
  const start = positions.length ? Math.max(0, Math.min(...positions) - 1500) : 0;
  return text.slice(start, start + max);
}

async function mapLimit<T>(items: T[], limit: number, run: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
  }));
}

export class DiscoveryError extends Error {
  constructor(readonly reason: "not-configured" | "no-evidence" | "rate-limit" | "invalid-key" | "unavailable") {
    super(`Technical source discovery failed: ${reason}`);
    this.name = "DiscoveryError";
  }
}

export interface DiscoveryOptions {
  /** Tavily search bound to the configured key; undefined when not configured. */
  search?: TavilySearch | undefined;
  fetchSource?: FetchSource;
  /** URLs already recorded for this identity in the catalog. */
  storedUrls?: string[];
  manufacturer?: string | null;
  /** Epoch milliseconds after which no new search or download starts. */
  deadline?: number;
}

/** Limits that keep one extraction request well below Gemini's inline request size. */
export const EVIDENCE_LIMITS = { documents: 3, documentBytes: 8_000_000, totalDocumentBytes: 9_000_000, pages: 3, images: 20, imageBytes: 4_000_000, totalImageBytes: 5_000_000, imageCandidates: 36, candidates: 12, concurrency: 4 };
const budget=(key:string,fallback:number,min:number,max:number)=>{const n=Number(process.env[key]);return Number.isInteger(n)&&n>=min&&n<=max?n:fallback;};

/**
 * Finds and downloads evidence for one exact identity:
 * 1. stored catalog sources and reviewed manufacturer URLs, then up to two Tavily
 *    searches (datasheet; pinout and mechanical drawing);
 * 2. candidates that do not mention the requested model are rejected; the rest are
 *    ranked manufacturer > distributor > other, exact > family match, PDF first;
 * 3. PDFs, page text and images are downloaded through `publicResource` (HTTPS only,
 *    public addresses, size, type and time limits) with bounded concurrency, and PDF
 *    links found on relevant pages are followed once.
 * Search-result text is never used as evidence; only downloaded content is returned.
 */
export async function findEvidence(name: string, options: DiscoveryOptions = {}): Promise<Evidence> {
  const fetchSource = options.fetchSource ?? publicResource;
  const deadline = options.deadline ?? Date.now() + 35000;
  const candidates = new Map<string, { url: string; title: string; tier: SourceTier; score: number }>();
  let rejected = 0, queries = 0;
  const rejectedUrls = new Set<string>();
  let searchFailure: TavilyFailure | undefined;
  const add = (url: string, title: string, bonus: number, relevance: "exact" | "family") => {
    try { if (new URL(url).protocol !== "https:") return; } catch { return; }
    const tier = sourceTier(url, name, options.manufacturer);
    const score = TIER_WEIGHT[tier] + (relevance === "exact" ? 5 : 2) + (/\.pdf(?:$|\?)/i.test(url) ? 3 : 0) + bonus;
    const existing = candidates.get(url);
    if (!existing || existing.score < score) candidates.set(url, { url, title: title || existing?.title || "", tier, score });
  };
  // Stored and reviewed URLs were already confirmed for this identity.
  for (const url of options.storedUrls ?? []) add(url, "", 100, "exact");
  for (const url of verifiedManufacturerUrls(name)) add(url, "", 90, "exact");
  const imageCandidates: {url:string;description:string}[] = [];
  const imageQueries:string[]=[];
  if (options.search) {
    const searches = [
      { query: `${name} product photo front back top bottom close up`, images: true },
      { query: `${name} datasheet pdf manufacturer product`, images: true },
      { query: `${name} photographs product detail connector electronic components`, images: true },
    ];
    for (const [index, search] of searches.entries()) {
      if (Date.now() > deadline - 15000) break;
      if (index >= budget('COMPONENT_IMAGE_SEARCH_QUERIES',3,1,4)) break;
      queries++;
      imageQueries.push(search.query);
      try {
        const response = await options.search(search.query, { includeImages: search.images });
        for (const result of response.results) {
          const relevance = identityRelevance(name, `${result.url} ${result.title} ${result.content}`);
          if (!relevance) { if (!rejectedUrls.has(result.url)) { rejectedUrls.add(result.url); rejected++; } continue; }
          add(result.url, result.title, Math.min(Math.max(result.score, 0), 1) * 2, relevance);
        }
        for (const image of response.images)
          if (!irrelevantImageUrl(image.url) && !imagePackageConflict(name, `${image.url} ${image.description}`) && identityRelevance(name, `${image.url} ${image.description}`) === "exact") imageCandidates.push(image);
      } catch (error) {
        searchFailure = (error as { reason?: TavilyFailure }).reason ?? "unavailable";
        break;
      }
    }
  }
  if (!candidates.size) {
    if (!options.search) throw new DiscoveryError(options.storedUrls?.length ? "no-evidence" : "not-configured");
    if (searchFailure === "rate-limit" || searchFailure === "invalid-key") throw new DiscoveryError(searchFailure);
    if (searchFailure) throw new DiscoveryError("unavailable");
    throw new DiscoveryError("no-evidence");
  }

  const documents: EvidenceDocument[] = [], pages: EvidencePage[] = [], images: EvidenceImage[] = [];
  let documentBytes = 0;
  const seen = new Set<string>(), documentHashes = new Set<string>();
  // Exact-product and photo-source pages win the limited page slots after retrieval, not arrival order.
  const pagePool: (EvidencePage & { exact: boolean })[] = [];
  const followUps: { url: string; tier: SourceTier }[] = [];
  // Manufacturer pages often link the exact product page (with its photographs) by model number.
  const productLinks: { url: string; tier: SourceTier }[] = [];
  const modelIds = name.match(/\b\d{4,}\b/g) ?? [];
  const pageImages: { url: string; tier: SourceTier; description:string; sourcePage?:string }[] = [];
  const imageRejected:{url:string;reason:string}[]=[];
  const imageBudget=budget('COMPONENT_IMAGE_TOTAL_BYTES',EVIDENCE_LIMITS.totalImageBytes,100_000,6_000_000);
  const limit=budget('COMPONENT_IMAGE_MAX_COUNT',EVIDENCE_LIMITS.images,1,20);
  const hint=name+' '+imageCandidates.map(item=>item.description).join(' ');
  const complex=/arduino|development|dev board|esp32/i.test(hint), board=/module|sensor|board|arduino|esp32/i.test(hint);
  const target=Math.min(limit,complex?20:board?12:/\bic\b|dip|soic|qfn/i.test(name)?8:5);
  const remaining = () => deadline - Date.now();
  const keepImage = async (resource: Resource, tier: SourceTier, description='',sourcePage?:string) => {
    const mimeType = imageType(resource.body, resource.type);
    if (!mimeType || irrelevantImageUrl(resource.url) || images.some((i) => i.url === resource.url)) return false;
    const bounds=imageDimensions(resource.body,mimeType);
    if (!bounds || bounds.width<350 || bounds.height<250 || bounds.width*bounds.height>40_000_000) {imageRejected.push({url:resource.url,reason:'invalid or insufficient image dimensions'});return false;}
    if (imageModelConflict(name,resource.url)) {imageRejected.push({url:resource.url,reason:'image URL explicitly names a different model'});return false;}
    if (ambiguousNumericGallery(name,resource.url,tier)) {imageRejected.push({url:resource.url,reason:'ambiguous third-party gallery identifier; identity not established'});return false;}
    if (/(?:^|[\/_.-])(?:box|unbox|pack|package)(?:[\/_.-]|\d)/i.test(new URL(resource.url).pathname)) {imageRejected.push({url:resource.url,reason:'packaging image'});return false;}
    if (/(?:^|[\/_. -])(?:diagram|schematic|pinout|drawing|logo|packaging|thumbnail|project|application|lifestyle|planting|test)(?:[\/_. ?-]|$)/i.test(`${resource.url} ${description}`)) {imageRejected.push({url:resource.url,reason:'diagram or non-product image'});return false;}
    let info:Awaited<ReturnType<typeof inspectImage>>;try {info=await inspectImage(resource.body);} catch(error){imageRejected.push({url:resource.url,reason:error instanceof Error?error.message:'image decode failed'});return false;}
    images.push({ url: resource.url, mimeType, data: resource.body.toString("base64"), tier, ...info,reason:`${tier} source; exact identity ${sourcePage?'on product page':'in search metadata'}; ${info.width}×${info.height}; viewpoint unverified`,...(sourcePage?{sourcePage}:{}) });
    return true;
  };
  const retrieve = async (url: string, title: string, tier: SourceTier, follow: boolean) => {
    if (seen.has(url) || seen.has(canonicalSourceUrl(url)) || remaining() < 2000) return;
    seen.add(url); seen.add(canonicalSourceUrl(url));
    try {
      const resource = await fetchSource(url, EVIDENCE_LIMITS.documentBytes, 3, Math.min(15000, remaining()));
      if (resource.type.startsWith("image/")) { if (resource.body.length <= EVIDENCE_LIMITS.imageBytes && ((options.storedUrls??[]).includes(url) || identityRelevance(name,`${resource.url} ${title}`)==='exact')) await keepImage(resource, tier,title); return; }
      if (resource.type === "application/pdf") {
        if (resource.body.subarray(0, 5).toString() !== "%PDF-") { rejected++; return; }
        // The same file under tracking parameters, fragments or mirror hosts takes one slot.
        const digest = createHash('sha256').update(resource.body).digest('hex');
        if (documentHashes.has(digest)) return;
        if (documents.length >= EVIDENCE_LIMITS.documents || documentBytes + resource.body.length > EVIDENCE_LIMITS.totalDocumentBytes) return;
        documentHashes.add(digest);
        documentBytes += resource.body.length;
        documents.push({ url: resource.url, title: title || new URL(resource.url).hostname, format: "PDF", data: resource.body.toString("base64"), tier });
        return;
      }
      if (resource.type !== "text/html") return;
      const html = resource.body.toString("utf8");
      const text = htmlText(html);
      const ownTitle = htmlTitle(html);
      const pageTitle = ownTitle || title;
      // The downloaded page itself must name the identity; a matching URL or search
      // result title alone is not enough.
      const pageRelevance=identityRelevance(name, `${ownTitle} ${text.slice(0, 200000)}`);
      if (!pageRelevance) { rejected++; return; }
      if (text.length >= 200)
        pagePool.push({ url: resource.url, title: pageTitle || new URL(resource.url).hostname, text: relevantExcerpt(text, name), tier, exact: pageRelevance === 'exact' && exactProductPage(name, resource.url, pageTitle) });
      if(pageRelevance==='exact' && exactProductPage(name,resource.url,pageTitle)) for (const picture of imageUrls(html, resource.url, name)) if (!imagePackageConflict(name, picture)) pageImages.push({ url: picture, tier,description:pageTitle,sourcePage:resource.url });
      if (follow) {
        for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+\.pdf(?:\?[^"']*)?)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
          try {
            const link = new URL(match[1]!.replace(/&amp;/g, "&"), resource.url).toString();
            const anchor = htmlText(match[2] ?? "");
            // Only links that name the requested model; a generic "datasheet" link
            // on a shop page may belong to another product.
            if (link.startsWith("https:") && identityRelevance(name, `${link} ${anchor}`))
              followUps.push({ url: link, tier: sourceTier(link, name, options.manufacturer) });
          } catch { /* invalid link */ }
          if (followUps.length >= 4) break;
        }
        if (tier === 'manufacturer' && modelIds.length) for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi)) {
          try {
            const link = new URL(match[1]!.replace(/&amp;/g, "&"), resource.url).toString();
            // Product pages carry the identifier as their final path segment (…/product/<id>); sub-listings do not.
            const last = new URL(link).pathname.replace(/\/+$/, '').split('/').pop() ?? '';
            if (!link.startsWith("https:") || /\.(?:pdf|png|jpe?g|gif|webp|zip)(?:\?|$)/i.test(link) || !modelIds.every(id => new RegExp(`(^|[^0-9])${id}([^0-9]|$)`).test(last))) continue;
            if (sourceTier(link, name, options.manufacturer) !== 'manufacturer' || productLinks.some(item => item.url === link)) continue;
            productLinks.push({ url: link, tier: 'manufacturer' });
          } catch { /* invalid link */ }
          if (productLinks.length >= 2) break;
        }
      }
    } catch {
      // A blocked, oversized, slow or unavailable source is never treated as evidence.
    }
  };
  const ranked = [...candidates.values()].sort((a, b) => b.score - a.score).slice(0, EVIDENCE_LIMITS.candidates);
  await mapLimit(ranked, EVIDENCE_LIMITS.concurrency, (c) => retrieve(c.url, c.title, c.tier, true));
  if (documents.length < EVIDENCE_LIMITS.documents)
    await mapLimit(followUps, EVIDENCE_LIMITS.concurrency, (c) => retrieve(c.url, "", c.tier, false));
  await mapLimit(productLinks, EVIDENCE_LIMITS.concurrency, (c) => retrieve(c.url, "", c.tier, false));
  const photoCandidates=[...pageImages, ...imageCandidates.map((item) => ({ ...item, tier: sourceTier(item.url, name, options.manufacturer) }))].sort((a,b)=>TIER_WEIGHT[b.tier]-TIER_WEIGHT[a.tier] || Number('sourcePage' in b)-Number('sourcePage' in a)).slice(0,EVIDENCE_LIMITS.imageCandidates);
  await mapLimit(photoCandidates,EVIDENCE_LIMITS.concurrency,async candidate => {
    if (remaining() < 2000) return;
    if (seen.has(candidate.url)) return;
    seen.add(candidate.url);
    try {
      const picture = await fetchSource(candidate.url, EVIDENCE_LIMITS.imageBytes, 3, Math.min(10000, remaining()));
      await keepImage(picture, candidate.tier,candidate.description,'sourcePage' in candidate && typeof candidate.sourcePage === 'string' ? candidate.sourcePage : undefined);
    } catch { imageRejected.push({url:candidate.url,reason:'download unavailable or exceeds limit'}); }
  });
  const order = (tier?: SourceTier) => (tier ? TIER_WEIGHT[tier] : 0);
  documents.sort((a, b) => order(b.tier) - order(a.tier));
  const depth = (url: string) => { try { return new URL(url).pathname.split('/').filter(Boolean).length; } catch { return 99; } };
  const mainScore=(url:string)=>/(?:^|[\/_-])(main|product|front|hero)(?:[\/_-]|\d|\.)/i.test(url)?1:0;
  images.sort((a, b) => order(b.tier) - order(a.tier) || Number(!!b.sourcePage)-Number(!!a.sourcePage) || mainScore(b.url)-mainScore(a.url) || ((b.width??0)*(b.height??0))-((a.width??0)*(a.height??0)) || a.url.localeCompare(b.url));
  let bytes=0; const selected:EvidenceImage[]=[];
  for(const img of images){if(selected.some(i=>i.sha256===img.sha256 || (i.perceptualHash && img.perceptualHash && hashDistance(i.perceptualHash,img.perceptualHash)<=2))){imageRejected.push({url:img.url,reason:'duplicate or near duplicate'});continue;}const length=Buffer.byteLength(img.data,'base64');if(selected.length>=target || bytes+length>imageBudget){imageRejected.push({url:img.url,reason:'selection budget'});continue;} selected.push(img);bytes+=length;}
  const originalPhotographs=selected.length;
  if(board) for(const original of [...selected].sort((a,b)=>Number(/detail|close|front/i.test(b.url))-Number(/detail|close|front/i.test(a.url)))){
    if(selected.length>=target || remaining()<500)break;
    for(const crop of await imageCrops(Buffer.from(original.data,'base64')).catch(()=>[])){
      if(selected.length>=target || bytes+crop.bytes.length>imageBudget)break;
      selected.push({...original,mimeType:'image/png',data:crop.bytes.toString('base64'),sha256:createHash('sha256').update(crop.bytes).digest('hex'),width:crop.width,height:crop.height,crop:{x:crop.x,y:crop.y,width:crop.width,height:crop.height},reason:`Lossless foreground-focused crop of ${original.url}; identity and detail visibility unverified`});bytes+=crop.bytes.length;
    }
  }
  const photoPages = new Set(selected.map(image => image.sourcePage).filter(Boolean));
  pages.push(...pagePool.sort((a, b) => Number(b.exact) - Number(a.exact) || Number(photoPages.has(b.url)) - Number(photoPages.has(a.url)) || order(b.tier) - order(a.tier) || depth(a.url) - depth(b.url))
    .slice(0, EVIDENCE_LIMITS.pages).map(({ exact: _exact, ...page }) => page));
  if (!documents.length && !pages.length && !selected.length) throw new DiscoveryError(searchFailure === "rate-limit" ? "rate-limit" : "no-evidence");
  return {
    documents,
    ...(selected[0] ? { image: selected[0] } : {}),
    images:selected,
    pages,
    discovery: { queries, candidates: candidates.size, rejected,imageQueries,imageRejected, originalPhotographs, uniqueViewpoints: null, derivedCrops:selected.length-originalPhotographs, ...(searchFailure ? { searchFailure } : {}) },
  };
}
