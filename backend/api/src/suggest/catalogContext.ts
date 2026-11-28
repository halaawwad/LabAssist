export interface CatalogItem { key: string; name_en: string; name_ar: string; category_id: string; description: string; typical_supply_voltage: unknown; }
/** Compact factual catalog context adapted from AiPM. */
export function compactCatalog(items: CatalogItem[]) {
  return items.map(item => [item.key, item.name_en, item.name_ar, item.category_id, item.description, item.typical_supply_voltage == null ? "circuit-dependent" : `${item.typical_supply_voltage} V`].map(value => String(value).replace(/[\r\n|]/g, " ")).join(" | ")).join("\n");
}
