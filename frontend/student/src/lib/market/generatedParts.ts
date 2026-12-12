import { useEffect, useState } from "react";
import { loadComponentAssets } from "../../../../../shared/lab/componentAsset";
import { normalizeGeneratedDefinition } from "../../../../../shared/lab/generatedComponent";
import { catalogCategories, type CatalogComponent } from "@/lib/componentCatalog";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import { renderPartPreviews } from "@/lib/lab/usePartPreviews";
import type { MarketClient, Part } from "./client";

/**
 * Stored AI-generated catalog parts, loaded exactly as the 3D Lab loads them: the sealed definition
 * from `GET /catalog/parts/{key}`, its verified GLB asset, then `normalizeGeneratedDefinition`.
 * Nothing is generated or requested from a provider; the stored verification and pin restrictions
 * stay on the definition unchanged.
 */
export const isGeneratedKey = (key: string) => key.startsWith("generated-");

/** API category ids mapped onto the local workbench categories (same order as the seed). */
const CATEGORY_INDEX: Record<string, number> = {
  boards: 0,
  sensors: 1,
  actuators: 2,
  displays: 3,
  parts: 4,
  drivers: 5,
  wireless: 6,
  modules: 7,
};

export type GeneratedPart = {
  item: CatalogComponent;
  verification: string | null;
  preview?: string;
};

const loaded = new Map<string, Promise<GeneratedPart | null>>();

/** One stored generated part as a workbench/BOM/Lab component; cached per key and model version. */
export function loadGeneratedPart(client: MarketClient, part: Part): Promise<GeneratedPart | null> {
  const cacheKey = `${part.key}@${part.modelVersion}`;
  let pending = loaded.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      const detail = await client.part(part.key);
      const stored = detail.generated;
      // The Lab opens a generated part by this id, so it must be the part's own key.
      if (!stored || stored.id !== part.key) return null;
      await loadComponentAssets([stored], (uri) => client.componentAsset(uri));
      const def = normalizeGeneratedDefinition(stored);
      CATALOG_MAP[def.id] = def;
      const item: CatalogComponent = {
        key: detail.key,
        model: def.id,
        arabic: detail.nameAr,
        category: catalogCategories[CATEGORY_INDEX[detail.categoryId] ?? 4]!,
        voltage: detail.typicalSupplyVoltage ?? 0,
        name: detail.nameEn,
        def,
        description: detail.description,
      };
      const verification = (stored as { verification?: unknown }).verification;
      const result: GeneratedPart = {
        item,
        verification: typeof verification === "string" ? verification : null,
      };
      await renderPartPreviews([def], (_, image) => (result.preview = image)).catch(
        () => undefined,
      );
      return result;
    })();
    // A failure is not cached, so the next search retries it.
    pending.catch(() => loaded.delete(cacheKey));
    loaded.set(cacheKey, pending);
  }
  return pending;
}

/** Generated parts among `parts`, keyed by part key, as they finish loading. */
export function useGeneratedParts(client: MarketClient, parts: Part[]) {
  const [state, setState] = useState<Record<string, GeneratedPart>>({});
  const wanted = parts.filter((part) => isGeneratedKey(part.key));
  const signature = wanted.map((part) => `${part.key}@${part.modelVersion}`).join("|");
  useEffect(() => {
    let active = true;
    for (const part of wanted)
      void loadGeneratedPart(client, part).then(
        (result) => {
          if (active && result) setState((old) => ({ ...old, [part.key]: result }));
        },
        () => undefined,
      );
    return () => {
      active = false;
    };
    // `signature` captures the generated parts in view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, signature]);
  return state;
}
