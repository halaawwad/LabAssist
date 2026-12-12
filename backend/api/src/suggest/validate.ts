import { CatalogItem } from "./catalogContext";
import { detectLanguage } from "./language";
import { MAX_SUGGESTED_QUANTITY, type PartSuggestion, type SuggestionLanguage } from "./types";
import {
  assessIdentity,
  compactIdentity,
  isPlaceholderManufacturer,
  modelTokens,
  type IdentityKind,
} from "./exact-identity";

const MAX_TEXT = 300;
const MAX_SUMMARY = 800;

const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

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

/**
 * A recommended component that is not in the catalog. This is the response and BOM
 * contract the web and mobile clients already use (`POST /projects/:id/bom/suggestions`
 * rejects unknown fields), so it must keep exactly these fields. The richer metadata
 * travels separately in `RecommendationDetail`.
 */
export interface MissingSuggestion {
  name: string;
  identity: string;
  quantity: number;
  role: string;
  reason: string;
}

/** Exact-model metadata for one recommendation, keyed by its identity. */
export interface RecommendationDetail {
  identity: string;
  name: string;
  kind: IdentityKind;
  manufacturer: string | null;
  modelNumber: string | null;
  specifications: { label: string; value: string }[];
  compatibility: string[];
  /** AI knowledge only; documents confirm the identity when the student presses Generate. */
  identityStatus: "AI_RECOMMENDED_UNVERIFIED";
}

/** A recommendation rejected by a deterministic rule; it may be sent for correction. */
export interface RejectedSuggestion {
  name: string;
  identity: string;
  rule: string;
}

export interface ValidatedSuggestions {
  language: SuggestionLanguage;
  summary: string;
  parts: PartSuggestion[];
  /** Items removed: unknown keys, invalid quantities or malformed entries. */
  dropped: number;
  missing: MissingSuggestion[];
  details: RecommendationDetail[];
  /** Generic or invalid identities, eligible for one correction request. */
  rejected: RejectedSuggestion[];
}

const hasLink = (value: string) => /https?:\/\/|www\.|[\u0000-\u001f]/i.test(value);
const MAX_IDENTITY = 120;

export type MissingCheck =
  | { ok: true; item: MissingSuggestion; detail: RecommendationDetail; replaces?: string }
  | { ok: false; rejected?: RejectedSuggestion; replaces?: string };

/**
 * Validates one recommended component. Structural problems drop it; a generic or
 * fabricated-looking identity rejects it with the rule name so it can be corrected.
 * Only the display name and inconsistent model numbers are repaired.
 */
export function validateMissingItem(entry: unknown): MissingCheck {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { ok: false };
  const item = entry as Record<string, unknown>;
  const replaces = clean(item["replaces"], MAX_TEXT) || undefined;
  const withReplaces = <T extends object>(value: T) => (replaces ? { ...value, replaces } : value);
  let name = clean(item["name"], MAX_IDENTITY);
  const identity = clean(item["identity"], MAX_IDENTITY + 1);
  const role = clean(item["role"], MAX_TEXT);
  const reason = clean(item["reason"], MAX_TEXT);
  const kind: IdentityKind = item["identityKind"] === "passive" ? "passive" : "model";
  if (!name || !role || !reason || !isValidQuantity(item["quantity"]) || [name, role, reason].some(hasLink))
    return { ok: false };
  const reject = (rule: string): MissingCheck =>
    withReplaces({ ok: false as const, rejected: { name, identity: identity.slice(0, MAX_IDENTITY), rule } });
  if (!identity) return reject("missing-identity");
  if (identity.length > MAX_IDENTITY) return reject("identity-too-long");
  if (hasLink(identity)) return reject("identity-link");
  let manufacturer = clean(item["manufacturer"], 80);
  if (hasLink(manufacturer) || isPlaceholderManufacturer(manufacturer)) manufacturer = "";
  const assessment = assessIdentity(identity, kind, manufacturer);
  if (!assessment.exact) return reject(assessment.reason ?? "generic");
  let modelNumber = clean(item["modelNumber"], 80);
  // A model number must be part of the identity; otherwise the two disagree.
  if (modelNumber && (hasLink(modelNumber) || !compactIdentity(identity).includes(compactIdentity(modelNumber))))
    modelNumber = "";
  if (modelNumber && kind === "model" && assessIdentity(modelNumber, "model", manufacturer).exact === false)
    modelNumber = "";
  const specifications = (Array.isArray(item["specifications"]) ? item["specifications"] : [])
    .flatMap((spec: unknown) => {
      if (!spec || typeof spec !== "object") return [];
      const label = clean((spec as Record<string, unknown>)["label"], 40);
      const value = clean((spec as Record<string, unknown>)["value"], 80);
      return label && value && !hasLink(label) && !hasLink(value) ? [{ label, value }] : [];
    })
    .slice(0, 6);
  if (kind === "model" && !specifications.length) return reject("missing-specifications");
  const compatibility = (Array.isArray(item["compatibility"]) ? item["compatibility"] : [])
    .map((value: unknown) => clean(value, 160))
    .filter((value: string) => value && !hasLink(value))
    .slice(0, 4);
  // The name shown to the student must carry the model number, not a category.
  const tokens = modelTokens(identity);
  if (kind === "model" && tokens.length && !tokens.some((token) => compactIdentity(name).includes(token)))
    name = identity;
  return withReplaces({
    ok: true as const,
    item: { name, identity, quantity: item["quantity"] as number, role, reason },
    detail: {
      identity,
      name,
      kind,
      manufacturer: manufacturer || null,
      modelNumber: modelNumber || null,
      specifications,
      compatibility,
      identityStatus: "AI_RECOMMENDED_UNVERIFIED" as const,
    },
  });
}

/** Merges recommendations of the same identity (case, spacing and punctuation ignored). */
export function mergeMissing(
  entries: { item: MissingSuggestion; detail: RecommendationDetail }[],
): { missing: MissingSuggestion[]; details: RecommendationDetail[] } {
  const merged = new Map<string, { item: MissingSuggestion; detail: RecommendationDetail }>();
  for (const entry of entries) {
    const key = compactIdentity(entry.item.identity) || entry.item.identity.toLowerCase();
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { item: { ...entry.item }, detail: entry.detail });
      continue;
    }
    existing.item.quantity = Math.min(MAX_SUGGESTED_QUANTITY, existing.item.quantity + entry.item.quantity);
    if (!existing.item.role.includes(entry.item.role)) existing.item.role = `${existing.item.role} · ${entry.item.role}`.slice(0, MAX_TEXT);
  }
  const values = [...merged.values()];
  return { missing: values.map((value) => value.item), details: values.map((value) => value.detail) };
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
  const accepted: { item: MissingSuggestion; detail: RecommendationDetail }[] = [];
  const rejected: RejectedSuggestion[] = [];
  for (const entry of record["missing"]) {
    const result = validateMissingItem(entry);
    if (result.ok) accepted.push(result);
    else if (result.rejected) rejected.push(result.rejected);
    else dropped++;
  }
  return {
    ...mergeMissing(accepted),
    rejected,
    language,
    summary: clean(record["summary"], MAX_SUMMARY),
    parts: mergeSuggestions(valid),
    dropped,
  };
}

/** Validates a correction answer: each item must name the rejected item it replaces. */
export function validateCorrection(raw: unknown, rejected: RejectedSuggestion[]) {
  if (typeof raw !== "object" || raw === null || !Array.isArray((raw as Record<string, unknown>)["missing"]))
    return null;
  const pending = new Set(rejected.map((item) => item.name));
  const accepted: { item: MissingSuggestion; detail: RecommendationDetail; replaces: string }[] = [];
  for (const entry of (raw as { missing: unknown[] }).missing) {
    const result = validateMissingItem(entry);
    // Only replacements for items we asked about are accepted; nothing new is added.
    if (!result.ok || !result.replaces || !pending.has(result.replaces)) continue;
    accepted.push({ item: result.item, detail: result.detail, replaces: result.replaces });
    pending.delete(result.replaces);
  }
  return { accepted, unresolved: rejected.filter((item) => pending.has(item.name)) };
}
