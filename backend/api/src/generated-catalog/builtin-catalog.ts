/**
 * The existing built-in lab components (the definitions the web and mobile labs already draw).
 * A request that names one of them exactly is answered with that component; nothing is generated
 * and no provider is called. Matching is exact identity only, never similarity.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareIdentity, identityOf } from './identity-registry';

export type BuiltinPart = { key: string; model: string; name_en: string; name_ar: string; category_id: string; voltage: number | null; definition: { name: string; pins: any[] } & Record<string, unknown> };
const SOURCE = 'shared-data/20261203003000_complete_lab_catalog.json';
let cache: BuiltinPart[] | undefined;
/** The built-in lab catalog shipped with the backend; empty when unavailable. */
export function builtinParts(): BuiltinPart[] {
  if (cache) return cache;
  for (const base of [resolve(__dirname, '../..'), process.cwd()]) {
    try { cache = (JSON.parse(readFileSync(resolve(base, SOURCE), 'utf8')).parts ?? []) as BuiltinPart[]; return cache; } catch { /* try the next location */ }
  }
  return (cache = []);
}

const compact = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Model designations: tokens with both letters and digits, written without separators (HC-SR04 -> hcsr04). */
const modelIds = (value: string) => new Set(value.normalize('NFKC').toLowerCase().split(/[\s,;:()/]+/).map(compact).filter(t => t.length >= 3 && /[a-z]/.test(t) && /\d/.test(t)));
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every(x => b.has(x));

/**
 * The built-in part the request names exactly: the same full name, key or model id, or the same
 * non-empty set of model designations (e.g. "HC-SR04" and "HC-SR04 Ultrasonic Sensor"). A request
 * with a different or additional designation (a variant, a manufacturer part number) never matches.
 */
export function exactBuiltinPart(request: string, parts: BuiltinPart[] = builtinParts()): BuiltinPart | null {
  const wanted = compact(request), ids = modelIds(request);
  const requestedIdentity = identityOf(request);
  if (wanted.length < 2) return null;
  const matches = parts.filter(part => {
    const candidate = identityOf(part.name_en);
    if (requestedIdentity.form && candidate.form && requestedIdentity.form !== candidate.form) return false;
    if ((requestedIdentity.package || requestedIdentity.revision) && compareIdentity(requestedIdentity, candidate) !== 'exact') return false;
    const names = [part.name_en, part.key, part.model, part.definition?.name].filter(Boolean).map(String);
    if (names.some(name => compact(name) === wanted)) return true;
    const own = new Set(names.flatMap(name => [...modelIds(name)]));
    return ids.size > 0 && own.size > 0 && sameSet(ids, own);
  });
  return matches.length === 1 ? matches[0]! : null;
}
