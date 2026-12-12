import { catalogCategories, componentCatalog, type CatalogComponent } from "@/lib/componentCatalog";
import { CATALOG_MAP } from "@/lib/lab/catalog";
/**
 * Explicit mapping from an API catalog key to the local 3D/BOM/lab component.
 * Only an identical `key` matches: model ids (for example `arduino-uno`) and look-alike keys are never
 * normalised or guessed, so parts without an exact local key simply have no local 3D model.
 */
const byKey = new Map(componentCatalog.map((item) => [item.key, item]));
for (const [key, model, arabic, category, voltage] of [
  ["breadboard", "breadboard", "لوحة تجارب 830 نقطة", 4, 0],
  ["breadboard_400", "breadboard-400", "لوحة تجارب 400 نقطة", 4, 0],
  ["relay_2", "relay-2", "وحدة ريليه بقناتين", 5, 5],
  ["relay_8", "relay-8", "وحدة ريليه بثماني قنوات", 5, 5],
  ["xl4015", "xl4015", "محول XL4015", 5, 0],
  ["s_60_12", "s-60-12", "مزود طاقة S-60-12", 5, 12],
] as const) {
  const def = CATALOG_MAP[model]!;
  byKey.set(key, {
    key,
    model,
    arabic,
    category: catalogCategories[category]!,
    voltage,
    name: def.name,
    def,
    description: arabic,
  });
}
export function localPartForKey(key: string): CatalogComponent | null {
  return byKey.get(key) ?? null;
}
