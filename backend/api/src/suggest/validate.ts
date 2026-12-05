import { CatalogItem } from "./catalogContext";
import { detectLanguage } from "./language";
import { MAX_SUGGESTED_QUANTITY, type PartSuggestion, type SuggestionLanguage } from "./types";

const MAX_TEXT = 300;
const MAX_SUMMARY = 800;

const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

// Missing components have no verified catalog data. Their display fields stay generic;
// an optional identity is retained separately for an exact catalog lookup. The identity
// is still unverified and is never treated as an electrical specification.
const unsupportedMissingDetail = (value: string) =>
  /[\p{N}()\[\]\/]|\b(?:li[ -]?(?:ion|po|polymer)|lithium[ -]?(?:ion|polymer)|alkaline|nimh|nicd|lifepo|mah|volts?|watts?|amps?|ohms?|hertz|mhz|ghz|usb|ipx)\b|(?:\u0641\u0648\u0644\u062a|\u0648\u0627\u0637|\u0623\u0645\u0628\u064a\u0631|\u0627\u0645\u0628\u064a\u0631|\u0644\u064a\u062b\u064a\u0648\u0645)/iu.test(value);

export const isValidQuantity = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= MAX_SUGGESTED_QUANTITY;

/**
 * Merges entries with the same catalog key: quantities are added (capped), and distinct
 * roles and reasons are kept. Order follows each key's first appearance.
 */
export function mergeSuggestions(items: PartSuggestion[]): PartSuggestion[] {
  const merged = new Map<string, PartSuggestion>();
  for (const item of items) {
    const existing = merged.get(item.key);
    if (!existing) {
      merged.set(item.key, { ...item });
      continue;
    }
    existing.quantity = Math.min(MAX_SUGGESTED_QUANTITY, existing.quantity + item.quantity);
    if (item.role && !existing.role.includes(item.role))
      existing.role = existing.role ? `${existing.role} · ${item.role}` : item.role;
    if (item.reason && !existing.reason.includes(item.reason))
      existing.reason = existing.reason ? `${existing.reason} ${item.reason}` : item.reason;
  }
  return [...merged.values()];
}

export interface ValidatedSuggestions {
  language: SuggestionLanguage;
  summary: string;
  parts: PartSuggestion[];
  /** Items removed: unknown keys, invalid quantities or malformed entries. */
  dropped: number;
  missing: { name: string; identity?: string; quantity: number; role: string; reason: string }[];
}

/**
 * Strictly validates a parsed AI response. Returns null when the overall shape is unusable
 * (not an object, or no `parts` array). Individual invalid items are dropped and counted;
 * an empty `parts` result is valid and means "no matching parts".
 */
export function validateAiSuggestions(
  raw: unknown,
  description: string,
  catalog: CatalogItem[],
): ValidatedSuggestions | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const list = record["parts"];
  if (!Array.isArray(list) || !Array.isArray(record["missing"])) return null;
  const catalogByKey = new Map(catalog.map(item => [item.key, item]));
  const language =
    record["language"] === "ar" || record["language"] === "en"
      ? record["language"]
      : detectLanguage(description);
  let dropped = 0;
  const valid: PartSuggestion[] = [];
  for (const entry of list) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      dropped++;
      continue;
    }
    const item = entry as Record<string, unknown>;
    const key = item["key"];
    const role = clean(item["role"], MAX_TEXT);
    const reason = clean(item["reason"], MAX_TEXT);
    if (
      typeof key !== "string" ||
      !catalogByKey.has(key) ||
      !isValidQuantity(item["quantity"]) ||
      !role ||
      !reason
    ) {
      dropped++;
      continue;
    }
    valid.push({ key, quantity: item["quantity"], role, reason });
  }
  const missing = record["missing"].flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) { dropped++; return []; }
    const item = entry as Record<string, unknown>;
    const name = clean(item["name"], MAX_TEXT), identity = clean(item["identity"], 120), role = clean(item["role"], MAX_TEXT), reason = clean(item["reason"], MAX_TEXT);
    const validIdentity = !identity || (!/https?:\/\/|www\.|[\u0000-\u001f]/i.test(identity) && identity.length >= 2);
    if (!name || !role || !reason || !validIdentity || [name, role, reason].some(unsupportedMissingDetail) || !isValidQuantity(item["quantity"])) { dropped++; return []; }
    return [{ name, ...(identity ? { identity } : {}), quantity: item["quantity"], role, reason }];
  });
  return {
    missing,
    language,
    summary: clean(record["summary"], MAX_SUMMARY),
    parts: mergeSuggestions(valid),
    dropped,
  };
}
