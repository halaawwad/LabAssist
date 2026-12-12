import { compactIdentity, modelTokens } from "../suggest/exact-identity";

/** The part of the Prisma client this lookup needs; also works with a transaction client. */
export type IdentityQueryClient = {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
};

export interface CatalogIdentityMatch {
  key: string;
  nameEn: string;
  nameAr: string;
}

/** Collapses spacing and case the same way the catalog name lookup always has. */
export const normalizedIdentity = (name: string) =>
  name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

const UNKNOWN = /^(?:unknown|unverified|n\/a|)$/i;

/**
 * Finds active catalog components that are exactly the requested identity:
 * - the same name or key (case and spacing ignored, as before), or the same name
 *   ignoring punctuation ("ESP32 WROOM 32E" = "ESP32-WROOM-32E");
 * - a generated component whose stored exact model is the request's model
 *   number and every other word of the request also describes the stored component.
 *   "NE555" never matches "NE555P", and a "DS18B20 waterproof probe" request does not
 *   reuse a "Maxim DS18B20 TO-92" component.
 * No fuzzy matching: an ambiguous request returns several matches for the caller to reject.
 */
export async function findCatalogIdentityMatches(
  db: IdentityQueryClient,
  name: string,
  verifiedGeneratedOnly = false,
): Promise<CatalogIdentityMatch[]> {
  const normalized = normalizedIdentity(name);
  const compact = compactIdentity(name);
  const tokens = modelTokens(name);
  const rows = await db.$queryRaw<
    { key: string; name_en: string; name_ar: string; direct: boolean; model: string | null }[]
  >`SELECT p.key, p.name_en, p.name_ar,
      (lower(regexp_replace(btrim(p.name_en), '\\s+', ' ', 'g'))=${normalized}
        OR lower(regexp_replace(btrim(p.name_ar), '\\s+', ' ', 'g'))=${normalized}
        OR lower(p.key)=${normalized}
        OR (${compact} <> '' AND regexp_replace(lower(p.name_en), '[^a-z0-9]+', '', 'g')=${compact})) AS direct,
      m.definition->'exactIdentity'->>'model' AS model
    FROM labassist_student.catalog_parts p
    LEFT JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version AND m.sealed
    WHERE p.active AND (NOT ${verifiedGeneratedOnly}::boolean OR p.key NOT LIKE 'generated-%' OR m.definition->>'verification' IN ('VISUALLY_VERIFIED','ENGINEERING_VERIFIED','PARTIALLY_VERIFIED')) AND NOT coalesce(p.key LIKE 'generated-%' AND m.definition->'generation'->>'extraction' = 'none' AND NOT (m.definition ? 'engineering'), false) AND (
      lower(regexp_replace(btrim(p.name_en), '\\s+', ' ', 'g'))=${normalized}
      OR lower(regexp_replace(btrim(p.name_ar), '\\s+', ' ', 'g'))=${normalized}
      OR lower(p.key)=${normalized}
      OR (${compact} <> '' AND regexp_replace(lower(p.name_en), '[^a-z0-9]+', '', 'g')=${compact})
      OR (p.key LIKE 'generated-%' AND regexp_replace(lower(coalesce(m.definition->'exactIdentity'->>'model', '')), '[^a-z0-9]+', '', 'g') = ANY(${tokens}::text[]))
    )
    ORDER BY p.key
    LIMIT 10`;
  const words = name
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 2);
  const matches = rows.filter((row) => {
    if (row.direct) return true;
    const model = compactIdentity(row.model ?? "");
    if (!model || UNKNOWN.test(model) || !tokens.includes(model)) return false;
    // A request naming two different model numbers is not this single component.
    if (tokens.some((token) => token !== model)) return false;
    // Every other word of the request (manufacturer, package, form such as
    // "waterproof probe") must also describe the stored component.
    const stored = compactIdentity(row.name_en);
    return words.every((word) => model.includes(compactIdentity(word)) || stored.includes(compactIdentity(word)));
  });
  const unique = new Map(matches.map((row) => [row.key, { key: row.key, nameEn: row.name_en, nameAr: row.name_ar }]));
  return [...unique.values()];
}
