/**
 * One authoritative component identity registry (labassist_student.catalog_identities) used by catalog
 * search, request, reuse, recovery and publication. A canonical identity is owned by exactly one part
 * (database uniqueness); a later part with the same identity is linked as superseded, never deleted.
 *
 * Canonical identity: the manufacturer (when named) and the set of model designations (HC-SR04 -> hcsr04,
 * product numbers such as 2652), or the compact name when the request has no designation.
 * Comparison, request against registered part:
 *  - exact: same designations and compatible manufacturer, or the same compact name;
 *  - ambiguous: the request is less specific (fewer designations, or its compact name is contained in
 *    the part's), or the same designations under a different manufacturer qualifier: clarify, never guess;
 *  - distinct: anything else, including a more specific variant or a different manufacturer's product.
 */
const MANUFACTURERS = ['adafruit', 'sparkfun', 'dfrobot', 'seeed', 'seeedstudio', 'waveshare', 'pololu', 'keyestudio', 'elegoo', 'sunfounder', 'arduino', 'raspberrypi', 'espressif', 'bosch', 'texasinstruments', 'ti', 'stmicroelectronics', 'st', 'microchip', 'nxp', 'infineon', 'onsemi', 'analogdevices', 'maxim', 'meanwell', 'vishay', 'murata', 'tdk', 'sensirion', 'invensense', 'm5stack', 'lilygo', 'wemos', 'heltec', 'velleman', 'grove'];
const compact = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const words = (value: string) => value.normalize('NFKC').toLowerCase().split(/[\s,;:()/|]+/).filter(Boolean);

export type Identity = { manufacturer: string | null; ids: string[]; compact: string; canonical: string; leading?: string[]; form?: 'chip' | 'module' | 'board'; package?: string; revision?: string };
/** Explicit physical forms cannot be inferred from a shared chip designation. */
const physicalForm = (value: string): Identity['form'] => {
  const text = compact(value);
  if (/nodemcu|devkit|developmentboard|evaluationboard|breakoutboard/.test(text)) return 'board';
  if (/module|breakout/.test(text)) return 'module';
  if (/\bchip\b/i.test(value) || /integratedcircuit/.test(text)) return 'chip';
  if (/board/.test(text)) return 'board';
  return undefined;
};
const physicalPackage = (value: string) => {
  const match = value.match(/\b(?:pdip|dip|soic|sop|ssop|tssop|qfn|dfn|qfp|tqfp|sot)(?:[-\s]?\d+)?\b|\bto[-\s]?\d+\b/i);
  return match ? compact(match[0]) : undefined;
};
const physicalRevision = (value: string) => {
  const match = value.match(/\b(?:rev(?:ision)?\.?[\s-]*[a-z0-9]+|v\d+(?:\.\d+)*)\b/i);
  return match ? compact(match[0]).replace(/^revision/, 'rev') : undefined;
};
/** Words that precede a designation without naming a maker ("genuine BME280", "the HC-SR04"). */
const NOT_A_MAKER = new Set(['a', 'an', 'the', 'genuine', 'original', 'new', 'module', 'board', 'sensor', 'breakout']);
/** Canonical identity of a component name. */
export function identityOf(name: string): Identity {
  const tokens = words(name), joined = tokens.map(compact);
  // Two-word manufacturers ("texas instruments", "raspberry pi") are recognised joined.
  let manufacturer: string | null = null;
  for (let i = 0; i < joined.length && !manufacturer; i++) for (const span of [2, 1]) { const m = joined.slice(i, i + span).join(''); if (MANUFACTURERS.includes(m)) { manufacturer = m; break; } }
  // Designations carry digits; quantities with units (12v, 220mm, 3pins, 500ma) are ratings, not identities.
  const unit = /^\d+(?:\.\d+)?(?:v|vdc|vac|a|ma|mah|w|mw|mm|cm|m|in|inch|hz|khz|mhz|g|kg|rpm|ohm|ohms|kohm|k|pin|pins|p|x)$/;
  const packageOrRevision = /^(?:(?:pdip|dip|soic|sop|ssop|tssop|qfn|dfn|qfp|tqfp|sot|to)\d+|v\d+|rev(?:ision)?\d+)$/;
  const ids = [...new Set(joined.filter(t => t.length >= 3 && /\d/.test(t) && !unit.test(t) && !packageOrRevision.test(t)))].sort();
  const full = compact(name);
  // Words before the first designation: an unrecognised one may be a manufacturer we do not know ("Acme BME280").
  const first = joined.findIndex(t => ids.includes(t));
  const leading = first > 0 ? joined.slice(0, first).filter(t => t && !NOT_A_MAKER.has(t)) : [];
  return { manufacturer, ids, compact: full, canonical: ids.length ? `${manufacturer ?? '*'}|${ids.join('+')}` : `name|${full}`, leading, form: physicalForm(name), package: physicalPackage(name), revision: physicalRevision(name) };
}
/** Registry keys of a name: its exact-name key, and its designation key when it has designations. */
export const identityKeys = (identity: Identity) => [`name|${identity.compact}`, ...(identity.ids.length ? [identity.canonical] : [])];
/** Active jobs and checkpoints must not be shared by explicitly different products. */
export const generationIdentityKey = (identity: Identity) => {
  const qualifier = !identity.manufacturer && identity.ids.length ? identity.leading?.join('+') : undefined;
  return `${identity.canonical}|job:v2${identity.form ? `|form:${identity.form}` : ''}${identity.package ? `|package:${identity.package}` : ''}${identity.revision ? `|revision:${identity.revision}` : ''}${qualifier ? `|qualifier:${qualifier}` : ''}`;
};

export type Match = 'exact' | 'ambiguous' | 'distinct';
/** How a request relates to one registered identity. */
export function compareIdentity(request: Identity, part: Identity): Match {
  if (!request.compact) return 'distinct';
  if (request.compact === part.compact) return 'exact';
  if (request.form && part.form && request.form !== part.form) return 'distinct';
  const sameMaker = !request.manufacturer || !part.manufacturer || request.manufacturer === part.manufacturer;
  if (request.ids.length && part.ids.length) {
    const subset = request.ids.every(id => part.ids.includes(id)), superset = part.ids.every(id => request.ids.includes(id));
    if (subset && request.form && !part.form) return 'ambiguous';
    if (subset && request.package) {
      if (!part.package) return 'ambiguous';
      if (request.package !== part.package) return request.package.startsWith(part.package) || part.package.startsWith(request.package) ? 'ambiguous' : 'distinct';
    }
    if (subset && request.revision) {
      if (!part.revision) return 'ambiguous';
      if (request.revision !== part.revision) return 'distinct';
    }
    if (request.manufacturer && part.manufacturer && request.manufacturer !== part.manufacturer) return 'distinct';
    // An unrecognised qualifier the part's name does not contain is never assumed to be the part's maker:
    // another maker's product is distinct, and against a part without a maker the student must clarify.
    const unknownMaker = !request.manufacturer && (request.leading ?? []).some(word => !part.compact.includes(word));
    if (unknownMaker && subset) return part.manufacturer ? 'distinct' : 'ambiguous';
    if (subset && superset) return request.manufacturer === part.manufacturer || !request.manufacturer ? 'exact' : 'ambiguous';
    if (subset && sameMaker) return 'ambiguous';
    return 'distinct';
  }
  if (!request.ids.length && request.compact.length >= 4 && part.compact.includes(request.compact)) return 'ambiguous';
  return 'distinct';
}

type Row = { identity_key: string; part_key: string; name_en: string; manufacturer: string | null; model_ids: string[]; compact_name: string; source: string };
type Db = { $queryRaw: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>; $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number> };
export type Resolution = { status: 'exact'; key: string } | { status: 'ambiguous'; candidates: { key: string; name: string }[] } | { status: 'none'; identity: Identity };
const SOURCE_RANK: Record<string, number> = { builtin: 0, catalog: 1, generated: 2 };

/** Resolves a request against every registered, active, non-superseded part. */
export async function resolveIdentity(db: Db, name: string): Promise<Resolution> {
  const identity = identityOf(name);
  const rows = await db.$queryRaw<Row[]>`SELECT i.identity_key, i.part_key, p.name_en, i.manufacturer, i.model_ids, i.compact_name, i.source
    FROM labassist_student.catalog_identities i JOIN labassist_student.catalog_parts p ON p.key=i.part_key
    WHERE p.active AND NOT EXISTS (
      SELECT 1 FROM labassist_student.catalog_part_links l
      JOIN labassist_student.catalog_parts owner ON owner.key=l.superseded_by
      WHERE l.part_key=i.part_key AND l.superseded_by IS NOT NULL
        AND regexp_replace(lower(owner.name_en), '[^a-z0-9]+', '', 'g') = regexp_replace(lower(p.name_en), '[^a-z0-9]+', '', 'g')
    )`;
  const scored = (Array.isArray(rows) ? rows : []).map(row => ({ row, match: compareIdentity(identity, { manufacturer: row.manufacturer, ids: row.model_ids ?? [], compact: row.compact_name, canonical: row.identity_key, form: physicalForm(row.name_en), package: physicalPackage(row.name_en), revision: physicalRevision(row.name_en) }) }));
  // A request that is only a designation shared by several parts (e.g. "ESP8266") is clarified, never guessed.
  if (identity.ids.length && identity.compact === identity.ids.join('')) {
    const sharing = [...new Map(scored.filter(s => (s.row.model_ids ?? []).length === identity.ids.length && identity.ids.every(id => (s.row.model_ids ?? []).includes(id))).map(s => [s.row.part_key, { key: s.row.part_key, name: s.row.name_en }])).values()];
    if (sharing.length > 1) return { status: 'ambiguous', candidates: sharing.slice(0, 5) };
    // ESP8266 identifies a chip family also used in modules and development boards;
    // one locally registered variant does not establish which physical product was requested.
    if (identity.compact === 'esp8266' && sharing.length === 1) return { status: 'ambiguous', candidates: sharing };
  }
  // An exact name names one part, even when two parts share a designation (e.g. two ESP8266 products).
  const named = [...new Set(scored.filter(s => s.row.compact_name === identity.compact).map(s => s.row.part_key))];
  if (named.length === 1) return { status: 'exact', key: named[0]! };
  const exact = [...new Set(scored.filter(s => s.match === 'exact').sort((a, b) => (SOURCE_RANK[a.row.source] ?? 9) - (SOURCE_RANK[b.row.source] ?? 9)).map(s => s.row.part_key))];
  if (exact.length === 1) return { status: 'exact', key: exact[0]! };
  const ambiguous = [...new Map([...scored.filter(s => s.match === 'exact' || s.match === 'ambiguous')].map(s => [s.row.part_key, { key: s.row.part_key, name: s.row.name_en }])).values()];
  if (ambiguous.length) return { status: 'ambiguous', candidates: ambiguous.slice(0, 5) };
  return { status: 'none', identity };
}

/**
 * Registers a part's identity; idempotent and concurrency-safe through the unique canonical key.
 * Returns the part that owns the identity: the given part, or an existing owner it is linked to.
 */
export async function registerIdentity(db: Db, partKey: string, name: string, source: 'builtin' | 'catalog' | 'generated'): Promise<string> {
  const identity = identityOf(name);
  let owner = partKey;
  for (const key of identityKeys(identity)) {
    await db.$executeRaw`INSERT INTO labassist_student.catalog_identities(identity_key,part_key,manufacturer,model_ids,compact_name,source,kind) VALUES(${key},${partKey},${identity.manufacturer},${identity.ids}::text[],${identity.compact},${source},${key.startsWith('name|') ? 'canonical' : 'alias'}) ON CONFLICT (identity_key) DO NOTHING`;
    const holder = (await db.$queryRaw<{ part_key: string; name_en: string }[]>`SELECT i.part_key,p.name_en FROM labassist_student.catalog_identities i JOIN labassist_student.catalog_parts p ON p.key=i.part_key WHERE i.identity_key=${key}`)[0];
    // A shared designation is not enough to supersede another physical product.
    // Only a collision on the full normalized name establishes the same identity.
    if (key.startsWith('name|') && holder && holder.part_key !== partKey && compact(holder.name_en) === identity.compact && owner === partKey) owner = holder.part_key;
  }
  // All natural keys can be held by aliases of other parts. Keep this distinct part
  // discoverable without overwriting those aliases or marking it as superseded.
  if (owner === partKey) await db.$executeRaw`INSERT INTO labassist_student.catalog_identities(identity_key,part_key,manufacturer,model_ids,compact_name,source,kind) SELECT ${`part|${partKey}|${identity.compact}`},${partKey},${identity.manufacturer},${identity.ids}::text[],${identity.compact},${source},'canonical' WHERE NOT EXISTS (SELECT 1 FROM labassist_student.catalog_identities WHERE part_key=${partKey}) ON CONFLICT (identity_key) DO NOTHING`;
  if (owner !== partKey) await db.$executeRaw`INSERT INTO labassist_student.catalog_part_links(part_key,superseded_by,reason) VALUES(${partKey},${owner},'same canonical identity as an existing part') ON CONFLICT (part_key) DO NOTHING`;
  return owner;
}

/** Registers every active part that has no identity yet; duplicates are linked, never deleted. Idempotent. */
export async function reconcileCatalogIdentities(db: Db): Promise<{ registered: number; linked: { part: string; owner: string }[] }> {
  const parts = await db.$queryRaw<{ key: string; name_en: string }[]>`SELECT p.key, p.name_en FROM labassist_student.catalog_parts p
    WHERE p.active AND NOT EXISTS (SELECT 1 FROM labassist_student.catalog_identities i WHERE i.part_key=p.key)
      AND NOT EXISTS (SELECT 1 FROM labassist_student.catalog_part_links l WHERE l.part_key=p.key) ORDER BY (p.key LIKE 'generated-%'), p.key`;
  const linked: { part: string; owner: string }[] = []; let registered = 0;
  for (const part of Array.isArray(parts) ? parts : []) {
    const owner = await registerIdentity(db, part.key, part.name_en, part.key.startsWith('generated-') ? 'generated' : 'catalog');
    if (owner === part.key) registered++; else linked.push({ part: part.key, owner });
  }
  return { registered, linked };
}
