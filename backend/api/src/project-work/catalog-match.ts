/** Resolve resistor specifications against existing catalog families, never an unrelated part. */
export function resistorCatalogKey(name: string, available: Set<string>): string | null {
  const normalized = name.normalize('NFKC').toLowerCase().replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).trim();
  const match = /^(?:resistor|resistance|مقاومة)\s*[·:]?\s*(\d+(?:\.\d+)?)\s*(k|m|kilo|mega|كيلو|ميجا)?\s*(?:ohms?|[ωΩ]|أوم|اوم)?$/.exec(normalized);
  if (!match) return null;
  const ohms = Number(match[1]) * (['k','kilo','كيلو'].includes(match[2]) ? 1000 : ['m','mega','ميجا'].includes(match[2]) ? 1000000 : 1);
  if (!Number.isFinite(ohms) || ohms <= 0) return null;
  const fixed = ohms === 220 ? 'resistor_220' : ohms === 10000 ? 'resistor_10k' : null;
  if (fixed && available.has(fixed)) return fixed;
  return available.has('resistor_variable') ? 'resistor_variable' : null;
}

export type CatalogIdentity = { key: string; name_en: string; name_ar: string };
const normalizeCatalogName = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[أإآ]/g,'ا').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[_—–-]/g,' ').replace(/\s+/g,' ').trim();
/** Match full identities or explicit configurable families; never guess a manufacturer variant. */
export function matchCatalogItem(name: string, catalog: CatalogIdentity[]): string | null {
  const normalized=normalizeCatalogName(name);
  const exact=catalog.filter(part=>[part.key,part.name_en,part.name_ar].some(alias=>normalizeCatalogName(alias)===normalized));
  if(exact.length===1)return exact[0].key;
  if(exact.length>1)return null;
  const available=new Set(catalog.map(part=>part.key));
  const resistor=resistorCatalogKey(name,available);
  if(resistor)return resistor;
  const power=/^(?:battery|batteries|power supply|power source|بطارية|بطاريه|بطاريات|باور سابلاي|مصدر طاقة|مصدر طاقه)(?:\s+\d+(?:\.\d+)?\s*(?:v|volt|volts|فولت|بولت)(?:\s+\d+(?:\.\d+)?\s*(?:a|amp|amps|امبير))?)?$/i.test(normalized);
  if(power&&available.has('power_source'))return 'power_source';
  const aliases: Record<string,string> = {'arduino mega':'arduino_mega','اردوينو ميجا':'arduino_mega','arduino mega 2560':'arduino_mega','breadboard':'breadboard','لوحة تجارب':'breadboard'};
  const key=aliases[normalized];
  return key&&available.has(key)?key:null;
}
